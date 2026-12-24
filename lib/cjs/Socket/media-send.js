"use strict";
/**
 * Paired-media sending, ported from Lyndrā-Blanys (MIT License):
 * HD dual upload, motion photo (image + video) and audio stickers, plus the
 * album flows behind sendMessage. Each feature relays a parent message first,
 * then a child tied to it through messageContextInfo.messageAssociation.
 *
 *   conn.sendHD(jid, { image, caption, hd })        hd: true or the HD media
 *   conn.sendHD(jid, { video, caption, hd })
 *   conn.sendImgVid(jid, { image, video, caption }) motion photo
 *   conn.sendAudioSticker(jid, { sticker, audio })
 * The same flows run from sendMessage content: { image, hd }, { image, video },
 * { audioSticker: { sticker, audio } }, { albumMessage: [...] } and
 * { album: [...] }.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.makeMediaSendExtensions = void 0;
const boom_1 = require("@hapi/boom");
const index_cjs_1 = require("../../WAProto/index.cjs");
const index_js_1 = require("../Utils/index.js");
const audio_sticker_js_1 = require("../Utils/audio-sticker.js");
const album_js_1 = require("./album.js");
const AssociationType = index_cjs_1.proto.MessageAssociation.AssociationType;
const PairedMediaType = index_cjs_1.proto.ContextInfo.PairedMediaType;
const makeMediaSendExtensions = ({ config, authState, messageMutex, upsertMessage, relayMessage, generationOptions }) => {
    const relayOpts = (options) => ({
        useCachedGroupMetadata: options.useCachedGroupMetadata,
        statusJidList: options.statusJidList,
        additionalAttributes: options.additionalAttributes,
        additionalNodes: options.additionalNodes
    });
    const emit = (message) => {
        if (config.emitOwnEvents) {
            process.nextTick(() => { messageMutex.mutex(() => upsertMessage(message, 'append')); });
        }
    };
    const genOpts = (options, quoted) => ({
        ...generationOptions(options),
        quoted,
        messageId: (0, index_js_1.generateMessageIDV2)(authState.creds.me.id)
    });
    const relay = async (jid, message, options) => {
        await relayMessage(jid, message.message, { messageId: message.key.id, ...relayOpts(options) });
        emit(message);
    };
    /**
     * SD + HD dual upload: the parent carries pairedMediaType SD_*_PARENT and
     * the caption, the child carries HD_*_CHILD and is associated to the parent
     * with HD_IMAGE_DUAL_UPLOAD / HD_VIDEO_DUAL_UPLOAD. `content.hd` is `true`
     * (reuse the same media as HD) or the HD media itself. Resolves with the
     * parent message.
     */
    const sendHD = async (jid, content, options = {}) => {
        const isVideo = !!content.video;
        const media = isVideo ? content.video : content.image;
        if (!media) {
            throw new boom_1.Boom('sendHD needs { image } or { video }', { statusCode: 400 });
        }
        const hdSource = (content.hd && content.hd !== true) ? content.hd : media;
        const parentContent = { ...content };
        delete parentContent.hd;
        delete parentContent[isVideo ? 'image' : 'video'];
        const mediaKey = isVideo ? 'videoMessage' : 'imageMessage';
        const parent = await (0, index_js_1.generateWAMessage)(jid, parentContent, genOpts(options, options.quoted));
        const parentInner = (0, index_js_1.normalizeMessageContent)(parent.message);
        parentInner[mediaKey].contextInfo = {
            ...(parentInner[mediaKey].contextInfo || {}),
            pairedMediaType: isVideo ? PairedMediaType.SD_VIDEO_PARENT : PairedMediaType.SD_IMAGE_PARENT
        };
        await relay(jid, parent, options);
        const child = await (0, index_js_1.generateWAMessage)(jid, isVideo ? { video: hdSource } : { image: hdSource }, genOpts(options, undefined));
        const childInner = (0, index_js_1.normalizeMessageContent)(child.message);
        childInner[mediaKey].contextInfo = {
            ...(childInner[mediaKey].contextInfo || {}),
            pairedMediaType: isVideo ? PairedMediaType.HD_VIDEO_CHILD : PairedMediaType.HD_IMAGE_CHILD
        };
        child.message.messageContextInfo = {
            ...(child.message.messageContextInfo || {}),
            messageAssociation: {
                parentMessageKey: parent.key,
                associationType: isVideo ? AssociationType.HD_VIDEO_DUAL_UPLOAD : AssociationType.HD_IMAGE_DUAL_UPLOAD
            }
        };
        await relay(jid, child, options);
        return parent;
    };
    /**
     * Motion photo: the image (with caption) is the parent, the video is
     * associated to it with MOTION_PHOTO. Resolves with the parent message.
     */
    const sendImgVid = async (jid, content, options = {}) => {
        const { image, video, caption } = content;
        if (!image || !video) {
            throw new boom_1.Boom('sendImgVid needs { image, video }', { statusCode: 400 });
        }
        const parent = await (0, index_js_1.generateWAMessage)(jid, { image, caption }, genOpts(options, options.quoted));
        await relay(jid, parent, options);
        const child = await (0, index_js_1.generateWAMessage)(jid, { video }, genOpts(options, undefined));
        child.message.messageContextInfo = {
            ...(child.message.messageContextInfo || {}),
            messageAssociation: { associationType: AssociationType.MOTION_PHOTO, parentMessageKey: parent.key }
        };
        await relay(jid, child, options);
        return parent;
    };
    /**
     * Sticker with a sound: { sticker | image | video, audio | audioUrl },
     * see prepareAudioStickerMessage. Resolves with the sent message.
     */
    const sendAudioSticker = async (jid, content, options = {}) => {
        const message = await (0, audio_sticker_js_1.prepareAudioStickerMessage)(content || {}, generationOptions(options));
        const full = (0, index_js_1.generateWAMessageFromContent)(jid, message, genOpts(options, options.quoted));
        await relay(jid, full, options);
        return full;
    };
    /** sendMessage form: { albumMessage: [{ image } | { video }, ...], contextInfo?, caption? } */
    const sendAlbumContent = async (jid, content, options = {}) => {
        return (0, album_js_1.sendAlbumMessage)(jid, content, options, {
            createParentMessage: async (message, quoted) => (0, index_js_1.generateWAMessageFromContent)(jid, message, genOpts(options, quoted)),
            createMediaMessage: (mediaContent) => (0, index_js_1.generateWAMessage)(jid, mediaContent, genOpts(options, undefined)),
            relayMessage: (message) => relay(jid, message, options)
        });
    };
    /**
     * sendMessage array form: { album: [{ image }, { video }, ...], caption? }
     * sends the parent, then each media tied to it, waiting options.delayMs
     * (default 1500) before each child. Resolves with the parent message.
     */
    const sendAlbumArray = async (jid, content, options = {}) => {
        const items = content.album;
        if (!Array.isArray(items) || items.length < 2 || items.some(item => !item || ('image' in item === 'video' in item))) {
            throw new boom_1.Boom('Minimum provide 2 media to upload album message', { statusCode: 400 });
        }
        const parent = await (0, index_js_1.generateWAMessage)(jid, content, genOpts(options, options.quoted));
        await relay(jid, parent, options);
        const delayMs = options.delayMs ?? 1500;
        for (const item of items) {
            if (delayMs > 0) {
                await new Promise(resolve => setTimeout(resolve, delayMs));
            }
            const child = await (0, index_js_1.generateWAMessage)(jid, { ...item, albumParentKey: parent.key }, genOpts(options, undefined));
            const inner = (0, index_js_1.normalizeMessageContent)(child.message);
            if (!inner.imageMessage && !inner.videoMessage) {
                throw new boom_1.Boom('Invalid message type for album', { statusCode: 400 });
            }
            await relay(jid, child, options);
        }
        return parent;
    };
    return { sendHD, sendImgVid, sendAudioSticker, sendAlbumContent, sendAlbumArray };
};
exports.makeMediaSendExtensions = makeMediaSendExtensions;
