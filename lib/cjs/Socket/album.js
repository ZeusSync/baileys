"use strict";
/**
 * Album message sending, ported from Lyndrā-Blanys (MIT License).
 *
 * Send with: conn.sendMessage(jid, { albumMessage: [{ image }, { video }] })
 *        or: conn.sendMessage(jid, { album: [{ image }, { video }], caption })
 * The album parent (albumMessage with the expected image/video counts) is
 * relayed first, then each media message tied to it through
 * messageContextInfo.messageAssociation (MEDIA_ALBUM, parentMessageKey).
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendAlbumMessage = void 0;
const boom_1 = require("@hapi/boom");
const crypto_1 = require("crypto");
const index_cjs_1 = require("../../WAProto/index.cjs");
// caption (AlbumMessage field 1) belum ada di proto bawaan: tambahkan saat
// encode, pola yang sama dengan patch MemberLabel showAdminBadge.
(() => {
    const AM = index_cjs_1.proto.Message.AlbumMessage;
    if (!AM || AM.__captionPatched)
        return;
    const origEncode = AM.encode;
    AM.encode = function (message, writer) {
        writer = origEncode.call(this, message, writer);
        if (message && message.caption != null) {
            writer.uint32(10).string(message.caption);
        }
        return writer;
    };
    AM.__captionPatched = true;
})();
/**
 * Relay an album parent followed by its media, in order.
 * `content` is `{ albumMessage: [{ image } | { video }, ...], contextInfo?, caption? }`;
 * a top-level contextInfo is applied to items that do not carry their own.
 * `operations` provides createParentMessage(message, quoted),
 * createMediaMessage(contentWithAlbumParentKey) and relayMessage(message).
 * Resolves with the album parent message.
 */
const sendAlbumMessage = async (jid, content, options, operations) => {
    const items = content.albumMessage;
    if (!Array.isArray(items) || items.length === 0 || items.some(item => !item || ('image' in item === 'video' in item))) {
        throw new boom_1.Boom('albumMessage requires at least one image or video item', { statusCode: 400 });
    }
    const album = await operations.createParentMessage({
        messageContextInfo: { messageSecret: (0, crypto_1.randomBytes)(32) },
        albumMessage: {
            expectedImageCount: items.filter(item => 'image' in item).length,
            expectedVideoCount: items.filter(item => 'video' in item).length,
            ...(content.caption ? { caption: String(content.caption) } : {})
        }
    }, options.quoted);
    if (!album.message || !album.key.id) {
        throw new boom_1.Boom('failed to generate album parent message', { statusCode: 500 });
    }
    await operations.relayMessage(album);
    for (const item of items) {
        const contextInfo = content.contextInfo && Object.keys(content.contextInfo).length > 0 && !item.contextInfo
            ? content.contextInfo
            : item.contextInfo;
        const mediaMessage = await operations.createMediaMessage({
            ...item,
            ...(contextInfo ? { contextInfo } : {}),
            albumParentKey: album.key
        });
        if (!mediaMessage.message || !mediaMessage.key.id) {
            throw new boom_1.Boom('failed to generate album media message', { statusCode: 500 });
        }
        await operations.relayMessage(mediaMessage);
    }
    return album;
};
exports.sendAlbumMessage = sendAlbumMessage;
