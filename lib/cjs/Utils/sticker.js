"use strict";
/**
 * Sticker pack support: turn raw media into WhatsApp sticker webp files
 * (512x512, with pack EXIF metadata) and a 96x96 tray icon png.
 *
 * Send with: conn.sendMessage(jid, { stickerPacks: { name, publisher,
 *              description, stickers: [...] } })
 *
 * Conversion needs no extra package when a sticker already is webp (only
 * the EXIF chunk is written, in pure JS) and the tray icon already is png.
 * Other images use the optional "sharp" package when installed, otherwise
 * the ffmpeg binary; videos always need ffmpeg. When neither is available
 * a clear error is thrown instead of sending a broken pack.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.makeSticker = exports.writeExifToWebp = exports.convertToTrayIcon = exports.convertToWebp = exports.isAnimatedWebp = exports.isLikelyVideoBuffer = exports.isPng = exports.isWebp = void 0;
const boom_1 = require("@hapi/boom");
const child_process_1 = require("child_process");
const crypto_1 = require("crypto");
const isWebp = (buffer) => Buffer.isBuffer(buffer) && buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
exports.isWebp = isWebp;
const isPng = (buffer) => Buffer.isBuffer(buffer) && buffer.length >= 8 &&
    buffer[0] === 0x89 && buffer.toString('ascii', 1, 4) === 'PNG';
exports.isPng = isPng;
const isLikelyVideoBuffer = (buffer) => {
    if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
        return false;
    }
    // Matroska / WebM
    if (buffer.subarray(0, 4).toString('hex') === '1a45dfa3') {
        return true;
    }
    // AVI
    if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'AVI ') {
        return true;
    }
    // ISO-BMFF (mp4 / mov / m4v): "ftyp" box at offset 4, brand after it
    if (buffer.toString('ascii', 4, 8) === 'ftyp') {
        return /^(isom|iso2|mp4|M4V|M4A|avc1|dash|qt  )/.test(buffer.toString('ascii', 8, 12));
    }
    return false;
};
exports.isLikelyVideoBuffer = isLikelyVideoBuffer;
const isAnimatedWebp = (buffer) => {
    if (!(0, exports.isWebp)(buffer)) {
        return false;
    }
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
exports.isAnimatedWebp = isAnimatedWebp;
const runFfmpeg = (input, args, errorMessage) => new Promise((resolve, reject) => {
    const proc = (0, child_process_1.spawn)('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', ...args, 'pipe:1'], { stdio: ['pipe', 'pipe', 'pipe'] });
    const outChunks = [];
    const errChunks = [];
    let settled = false;
    const fail = (error) => {
        if (!settled) {
            settled = true;
            reject(error);
        }
    };
    proc.stdout.on('data', chunk => outChunks.push(chunk));
    proc.stderr.on('data', chunk => errChunks.push(chunk));
    proc.on('error', err => fail(err.code === 'ENOENT'
        ? new boom_1.Boom('sticker conversion needs the optional "sharp" package or the ffmpeg binary in PATH', { statusCode: 400 })
        : new boom_1.Boom(`ffmpeg failed to start: ${err.message}`, { statusCode: 500 })));
    proc.on('close', code => {
        if (settled) {
            return;
        }
        const out = Buffer.concat(outChunks);
        if (code !== 0 || !out.length) {
            const detail = Buffer.concat(errChunks).toString('utf8').trim().slice(0, 500);
            fail(new boom_1.Boom(detail ? `${errorMessage}: ${detail}` : errorMessage, { statusCode: 400 }));
            return;
        }
        settled = true;
        resolve(out);
    });
    proc.stdin.on('error', () => { });
    proc.stdin.end(input);
});
const loadSharp = () => {
    try {
        const loaded = require('sharp');
        const sharp = loaded?.default ?? loaded;
        return typeof sharp === 'function' ? sharp : undefined;
    }
    catch (error) {
        if (error.code !== 'MODULE_NOT_FOUND') {
            throw error;
        }
        return undefined;
    }
};
const scalePad = (size) => `scale='min(${size},iw)':'min(${size},ih)':force_original_aspect_ratio=decrease,format=rgba,pad=${size}:${size}:(ow-iw)/2:(oh-ih)/2:color=#00000000`;
const convertToWebp = async (buffer, { animated = false, quality = 60 } = {}) => {
    const isVideo = (0, exports.isLikelyVideoBuffer)(buffer);
    if (!isVideo) {
        const sharp = loadSharp();
        if (sharp) {
            return Buffer.from(await sharp(buffer, { animated: true })
                .resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
                .webp({ quality })
                .toBuffer());
        }
    }
    const args = animated || isVideo
        ? ['-vf', `${scalePad(512)},fps=15`, '-loop', '0', '-preset', 'default', '-an', '-vsync', '0', '-vcodec', 'libwebp', '-q:v', String(quality), '-f', 'webp']
        : ['-vf', scalePad(512), '-vframes', '1', '-vcodec', 'libwebp', '-q:v', String(quality), '-f', 'webp'];
    return runFfmpeg(buffer, args, 'ffmpeg could not convert the sticker to webp');
};
exports.convertToWebp = convertToWebp;
const convertToTrayIcon = async (buffer) => {
    if ((0, exports.isPng)(buffer)) {
        return buffer;
    }
    if (!(0, exports.isLikelyVideoBuffer)(buffer)) {
        const sharp = loadSharp();
        if (sharp) {
            return Buffer.from(await sharp(buffer)
                .resize(96, 96, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
                .png()
                .toBuffer());
        }
    }
    return runFfmpeg(buffer, ['-vf', scalePad(96), '-vframes', '1', '-vcodec', 'png', '-f', 'image2'], 'ffmpeg could not convert the tray icon to png');
};
exports.convertToTrayIcon = convertToTrayIcon;
const readChunks = (buf) => {
    const chunks = [];
    let offset = 12;
    while (offset + 8 <= buf.length) {
        const fourCC = buf.toString('ascii', offset, offset + 4);
        const size = buf.readUInt32LE(offset + 4);
        const dataStart = offset + 8;
        const data = buf.subarray(dataStart, dataStart + size);
        chunks.push({ fourCC, data });
        offset = dataStart + size + (size % 2);
    }
    return chunks;
};
const buildChunk = (fourCC, data) => {
    const header = Buffer.alloc(8);
    header.write(fourCC, 0, 4, 'ascii');
    header.writeUInt32LE(data.length, 4);
    const pad = data.length % 2 === 1 ? Buffer.from([0]) : Buffer.alloc(0);
    return Buffer.concat([header, data, pad]);
};
const buildExifChunkData = (json) => {
    const header = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
    const payload = Buffer.from(JSON.stringify(json), 'utf8');
    header.writeUInt32LE(payload.length, 14);
    return Buffer.concat([header, payload]);
};
const writeExifToWebp = (webpBuffer, { packId, packName = '', publisher = '', emojis = [], isAvatar = false } = {}) => {
    if (!(0, exports.isWebp)(webpBuffer)) {
        throw new boom_1.Boom('writeExifToWebp: not a valid webp buffer', { statusCode: 400 });
    }
    const chunks = readChunks(webpBuffer);
    const exifData = buildExifChunkData({
        'sticker-pack-id': packId || (0, crypto_1.randomUUID)(),
        'sticker-pack-name': packName,
        'sticker-pack-publisher': publisher,
        emojis: emojis.length ? emojis : ['🤖'],
        'is-avatar-sticker': isAvatar ? 1 : 0
    });
    let vp8x = chunks.find(c => c.fourCC === 'VP8X');
    const otherChunks = chunks.filter(c => c.fourCC !== 'VP8X' && c.fourCC !== 'EXIF');
    if (!vp8x) {
        const img = otherChunks.find(c => c.fourCC === 'VP8 ' || c.fourCC === 'VP8L');
        if (!img) {
            throw new boom_1.Boom('writeExifToWebp: no VP8/VP8L image data found', { statusCode: 400 });
        }
        let width;
        let height;
        if (img.fourCC === 'VP8 ') {
            width = (img.data.readUInt16LE(6) & 0x3fff);
            height = (img.data.readUInt16LE(8) & 0x3fff);
        }
        else {
            const b = img.data;
            width = 1 + (((b[2] & 0x3f) << 8) | b[1]);
            height = 1 + (((b[4] & 0xf) << 10) | (b[3] << 2) | ((b[2] & 0xc0) >> 6));
        }
        const flags = Buffer.alloc(4);
        flags[0] = 0x08;
        const dims = Buffer.alloc(6);
        dims.writeUIntLE(width - 1, 0, 3);
        dims.writeUIntLE(height - 1, 3, 3);
        vp8x = { fourCC: 'VP8X', data: Buffer.concat([flags, dims]) };
    }
    else {
        const flagsByte = vp8x.data[0] | 0x08;
        vp8x = { fourCC: 'VP8X', data: Buffer.concat([Buffer.from([flagsByte]), vp8x.data.subarray(1)]) };
    }
    const rebuilt = [vp8x, ...otherChunks, { fourCC: 'EXIF', data: exifData }];
    const payload = Buffer.concat(rebuilt.map(c => buildChunk(c.fourCC, c.data)));
    const out = Buffer.alloc(8 + 4 + payload.length);
    out.write('RIFF', 0, 4, 'ascii');
    out.writeUInt32LE(4 + payload.length, 4);
    out.write('WEBP', 8, 4, 'ascii');
    payload.copy(out, 12);
    return out;
};
exports.writeExifToWebp = writeExifToWebp;
const makeSticker = async (buffer, { pack = '', author = '', emojis = [], isPrivate = false, animated = false, quality = 60, packId } = {}) => {
    if (!Buffer.isBuffer(buffer) || !buffer.length) {
        throw new boom_1.Boom('makeSticker: empty sticker buffer', { statusCode: 400 });
    }
    // Already webp: only the pack EXIF is missing, no conversion needed.
    const webp = (0, exports.isWebp)(buffer)
        ? buffer
        : await (0, exports.convertToWebp)(buffer, { animated: animated || (0, exports.isLikelyVideoBuffer)(buffer), quality });
    return (0, exports.writeExifToWebp)(webp, { packId, packName: pack, publisher: author, emojis, isAvatar: isPrivate });
};
exports.makeSticker = makeSticker;
