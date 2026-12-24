"use strict";
/**
 * Audio sticker support, ported from Lyndrā-Blanys (MIT License):
 * stickers that carry a sound (audioStickerMessage > stickerMessage > audioMessage).
 *
 * Send with: conn.sendAudioSticker(jid, { sticker, audio })
 *        or: conn.sendMessage(jid, { audioSticker: { sticker, audio } })
 * The picture may also be { image } (converted to webp, needs the optional
 * "sharp" package unless it already is webp) or { video } (converted to an
 * animated webp with the ffmpeg binary, when available). Audio that is not
 * already ogg/opus or mp4/m4a is transcoded to ogg/opus with ffmpeg.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.prepareAudioStickerMessage = exports.downloadAudioSticker = exports.isAudioSticker = exports.getAudioSticker = void 0;
const boom_1 = require("@hapi/boom");
const child_process_1 = require("child_process");
const messages_js_1 = require("./messages.js");
const messages_media_js_1 = require("./messages-media.js");
// Upper bounds (bytes) for media converted in memory, so one big file cannot
// hold the process hostage.
const MAX_TRANSCODE_INPUT_BYTES = 64 * 1024 * 1024;
const MAX_AUDIO_INPUT_BYTES = 16 * 1024 * 1024;
const MAX_TRANSCODE_OUTPUT_BYTES = 16 * 1024 * 1024;
const toContent = (message) => (message?.message && !message?.conversation ? message.message : message);
/**
 * Read the two halves of an audio sticker. Works on a full WAMessage or a bare
 * `message`, and opens the audioStickerMessage wrapper (and any ephemeral /
 * view-once wrapper around it).
 * Returns `null` when the message is not a sticker with a sound.
 */
const getAudioSticker = (message) => {
    const inner = (0, messages_js_1.extractMessageContent)(toContent(message));
    const sticker = inner?.stickerMessage;
    const audio = sticker?.audioMessage;
    if (!sticker || !audio) {
        return null;
    }
    return {
        sticker,
        audio,
        seconds: audio.seconds != null ? Number(audio.seconds) : undefined,
        mimetype: audio.mimetype || undefined,
        animated: !!sticker.isAnimated
    };
};
exports.getAudioSticker = getAudioSticker;
const isAudioSticker = (message) => (0, exports.getAudioSticker)(message) !== null;
exports.isAudioSticker = isAudioSticker;
const readAll = async (stream, maxBytes) => {
    const chunks = [];
    let total = 0;
    for await (const chunk of stream) {
        total += chunk.length;
        if (maxBytes > 0 && total > maxBytes) {
            stream.destroy?.();
            throw new boom_1.Boom(`media exceeds ${maxBytes} bytes`, { statusCode: 413 });
        }
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
};
/**
 * Download both the sticker image and its sound.
 * `options` are the same options as downloadContentFromMessage.
 * @returns {Promise<{ sticker: Buffer, audio: Buffer }>}
 */
const downloadAudioSticker = async (message, options = {}) => {
    const parts = (0, exports.getAudioSticker)(message);
    if (!parts) {
        throw new boom_1.Boom('this message is not an audio sticker', { statusCode: 400 });
    }
    const [sticker, audio] = await Promise.all([
        (0, messages_media_js_1.downloadContentFromMessage)(parts.sticker, 'sticker', options).then(stream => readAll(stream, 0)),
        (0, messages_media_js_1.downloadContentFromMessage)(parts.audio, 'audio', options).then(stream => readAll(stream, 0))
    ]);
    return { sticker, audio };
};
exports.downloadAudioSticker = downloadAudioSticker;
const AUDIO_MIMETYPES = new Set(['audio/ogg; codecs=opus', 'audio/mp4', 'audio/m4a', 'audio/x-m4a']);
const STICKER_MIMETYPES = new Set(['image/webp', 'application/was']);
const mediaInput = (value) => (typeof value === 'string' || value instanceof URL ? { url: value } : value);
const isMp4 = (buffer) => buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp';
const isWebp = (buffer) => buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
const isAnimatedWebp = (buffer) => {
    let offset = 12;
    while (offset + 8 <= buffer.length) {
        const chunk = buffer.toString('ascii', offset, offset + 4);
        const size = buffer.readUInt32LE(offset + 4);
        if (chunk === 'ANIM' || chunk === 'ANMF') {
            return true;
        }
        if (chunk === 'VP8X' && offset + 8 < buffer.length && (buffer[offset + 8] & 0x02)) {
            return true;
        }
        offset += 8 + size + (size % 2);
    }
    return false;
};
/**
 * Run the ffmpeg binary (optional, only used when a conversion is needed)
 * with `media` on stdin and collect stdout, bounded by maxOutputBytes.
 */
const runFfmpeg = async (media, options, outputOptions, errorMessage, maxOutputBytes = MAX_TRANSCODE_OUTPUT_BYTES) => {
    const { stream } = await (0, messages_media_js_1.getStream)(mediaInput(media), options.options);
    const input = await readAll(stream, MAX_TRANSCODE_INPUT_BYTES);
    return new Promise((resolve, reject) => {
        const command = (0, child_process_1.spawn)('ffmpeg', ['-v', 'error', '-i', 'pipe:0', ...outputOptions, 'pipe:1']);
        const chunks = [];
        let total = 0;
        let failed = false;
        const fail = (error) => {
            if (failed) {
                return;
            }
            failed = true;
            command.kill('SIGKILL');
            reject(error);
        };
        command.on('error', (error) => {
            fail(error.code === 'ENOENT'
                ? new boom_1.Boom('audio sticker conversion needs the ffmpeg binary in PATH', { statusCode: 400 })
                : error);
        });
        command.stdout.on('data', (chunk) => {
            total += chunk.length;
            if (maxOutputBytes > 0 && total > maxOutputBytes) {
                fail(new boom_1.Boom(`${errorMessage} (output exceeds ${maxOutputBytes} bytes)`, { statusCode: 413 }));
                return;
            }
            chunks.push(chunk);
        });
        command.stderr.on('data', () => { });
        command.on('close', (code) => {
            if (failed) {
                return;
            }
            const buffer = Buffer.concat(chunks);
            if (code !== 0 || !buffer.length) {
                fail(new boom_1.Boom(errorMessage, { statusCode: 400 }));
                return;
            }
            resolve(buffer);
        });
        command.stdin.on('error', () => { });
        command.stdin.end(input);
    });
};
const videoToWebp = (video, options) => runFfmpeg(video, options, [
    '-vf', 'format=rgba,scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000',
    '-c:v', 'libwebp_anim', '-lossless', '0', '-q:v', '75', '-loop', '0', '-an', '-f', 'webp'
], 'ffmpeg produced an empty animated sticker');
const imageToWebp = async (image, options) => {
    const { stream } = await (0, messages_media_js_1.getStream)(mediaInput(image), options.options);
    const source = await readAll(stream, MAX_TRANSCODE_INPUT_BYTES);
    if (isWebp(source)) {
        return { buffer: source, isAnimated: isAnimatedWebp(source) };
    }
    if (isMp4(source)) {
        return { buffer: await videoToWebp(source, options), isAnimated: true, isVideo: true };
    }
    let sharp;
    try {
        const loaded = require('sharp');
        sharp = loaded?.default ?? loaded;
    }
    catch (error) {
        if (error.code !== 'MODULE_NOT_FOUND') {
            throw error;
        }
    }
    if (typeof sharp !== 'function') {
        throw new boom_1.Boom('image conversion needs the optional "sharp" package', { statusCode: 400 });
    }
    const buffer = Buffer.from(await sharp(source, { animated: true }).resize(512, 512, { fit: 'inside' }).webp({ quality: 80 }).toBuffer());
    return { buffer, isAnimated: isAnimatedWebp(buffer) };
};
const prepareSound = async (audio, audioOptions, options) => {
    const { stream } = await (0, messages_media_js_1.getStream)(mediaInput(audio), options.options);
    const source = await readAll(stream, MAX_AUDIO_INPUT_BYTES);
    if (!source.length) {
        throw new boom_1.Boom('audio sticker audio is empty', { statusCode: 400 });
    }
    if (source.toString('ascii', 0, 4) === 'OggS' && source.includes(Buffer.from('OpusHead'))) {
        audioOptions.mimetype = 'audio/ogg; codecs=opus';
        return { media: source, audioOptions };
    }
    if (isMp4(source)) {
        if (!AUDIO_MIMETYPES.has(audioOptions.mimetype?.toLowerCase()) || audioOptions.mimetype === 'audio/ogg; codecs=opus') {
            audioOptions.mimetype = 'audio/mp4';
        }
        return { media: source, audioOptions };
    }
    const media = await runFfmpeg(source, options, ['-vn', '-c:a', 'libopus', '-b:a', '64k', '-f', 'ogg'], 'ffmpeg produced empty ogg/opus audio');
    audioOptions.mimetype = 'audio/ogg; codecs=opus';
    return { media, audioOptions };
};
/**
 * Build the `audioStickerMessage` for `{ sticker | image | video, audio | audioUrl }`.
 * The picture becomes a webp sticker and the sound ogg/opus (ffmpeg is used
 * when they are not yet). `seconds` / `mimetype` at the top level, or
 * `stickerOptions` / `audioOptions`, are passed to the two media messages.
 * `options` are the prepareWAMessageMedia options (upload, logger, ...).
 */
const prepareAudioStickerMessage = async (content, options = {}) => {
    const kinds = ['sticker', 'image', 'video'].filter(kind => content?.[kind] != null);
    if (kinds.length !== 1) {
        throw new boom_1.Boom('audio sticker needs exactly one of { sticker, image, video }', { statusCode: 400 });
    }
    const audio = content.audio ?? content.audioUrl;
    if (audio == null) {
        throw new boom_1.Boom('audio sticker needs { audio } or { audioUrl }', { statusCode: 400 });
    }
    const stickerOptions = { ...content.stickerOptions };
    const audioOptions = { ...content.audioOptions };
    if (content.seconds != null) {
        audioOptions.seconds = content.seconds;
    }
    if (content.mimetype && !audioOptions.mimetype) {
        audioOptions.mimetype = content.mimetype;
    }
    stickerOptions.mimetype ||= 'image/webp';
    if (!STICKER_MIMETYPES.has(stickerOptions.mimetype.toLowerCase())) {
        throw new boom_1.Boom('audio sticker media must be image/webp or application/was', { statusCode: 400 });
    }
    const kind = kinds[0];
    let visual;
    let isAnimated = true;
    if (kind === 'video') {
        visual = await videoToWebp(content.video, options);
        stickerOptions.mimetype = 'image/webp';
        stickerOptions.width = 512;
        stickerOptions.height = 512;
    }
    else if (kind === 'image') {
        const converted = await imageToWebp(content.image, options);
        visual = converted.buffer;
        isAnimated = converted.isAnimated;
        stickerOptions.mimetype = 'image/webp';
        if (converted.isVideo) {
            stickerOptions.width = 512;
            stickerOptions.height = 512;
        }
    }
    else {
        visual = mediaInput(content.sticker);
    }
    const sound = await prepareSound(audio, audioOptions, options);
    const [sticker, soundMessage] = await Promise.all([
        (0, messages_js_1.prepareWAMessageMedia)({ sticker: visual, isAnimated, ...stickerOptions }, options),
        (0, messages_js_1.prepareWAMessageMedia)({ audio: sound.media, ...sound.audioOptions, ptt: false }, options)
    ]);
    sticker.stickerMessage.stickerSentTs ??= Date.now();
    sticker.stickerMessage.audioMessage = soundMessage.audioMessage;
    return { audioStickerMessage: { message: sticker } };
};
exports.prepareAudioStickerMessage = prepareAudioStickerMessage;
