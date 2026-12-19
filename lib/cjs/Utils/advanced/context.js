'use strict';
/**
 * ContextInfo helpers. Produces plain objects matching WAProto `ContextInfo`
 * fields (mentionedJid, isForwarded, forwardingScore, externalAdReply,
 * forwardedNewsletterMessageInfo, expiration). Pass the result as
 * `content.contextInfo` to sock.sendMessage or to a builder.
 */
Object.defineProperty(exports, '__esModule', { value: true });

const v = require('./validators');
const { isJidNewsletter } = require('../../WABinary/jid-utils');

const EXTERNAL_AD_REPLY_FIELDS = ['title', 'body', 'mediaType', 'thumbnailUrl', 'mediaUrl', 'thumbnail', 'sourceUrl', 'sourceId', 'sourceType', 'renderLargerThumbnail', 'showAdAttribution', 'containsAutoReply'];
const MEDIA_TYPES = { none: 0, image: 1, video: 2 };

const makeExternalAdReply = (input, path = 'externalAdReply') => {
	v.requireObject(input, path);
	const out = {};
	for (const field of EXTERNAL_AD_REPLY_FIELDS) if (input[field] !== undefined) out[field] = input[field];
	if (out.title !== undefined) v.requireString(out.title, `${path}.title`, { allowEmpty: true });
	if (out.body !== undefined) v.requireString(out.body, `${path}.body`, { allowEmpty: true });
	if (out.sourceUrl !== undefined) v.requireUrl(out.sourceUrl, `${path}.sourceUrl`);
	if (out.thumbnailUrl !== undefined) v.requireUrl(out.thumbnailUrl, `${path}.thumbnailUrl`);
	if (out.mediaType !== undefined) {
		if (typeof out.mediaType === 'string') {
			if (!Object.hasOwn(MEDIA_TYPES, out.mediaType)) throw new v.AdvancedMessageError('must be none, image or video', { path: `${path}.mediaType` });
			out.mediaType = MEDIA_TYPES[out.mediaType];
		} else if (![0, 1, 2].includes(out.mediaType)) {
			throw new v.AdvancedMessageError('must be none, image, video, 0, 1 or 2', { path: `${path}.mediaType` });
		}
	}
	if (out.thumbnail !== undefined && !(Buffer.isBuffer(out.thumbnail) || out.thumbnail instanceof Uint8Array)) {
		throw new v.AdvancedMessageError('must be a Buffer', { path: `${path}.thumbnail` });
	}
	return out;
};

const makeNewsletterForwardInfo = (input, path = 'newsletter') => {
	v.requireObject(input, path);
	const newsletterJid = v.requireString(input.jid ?? input.newsletterJid, `${path}.jid`);
	if (!isJidNewsletter(newsletterJid)) throw new v.AdvancedMessageError('must be a @newsletter JID', { path: `${path}.jid`, code: 'INVALID_JID' });
	const info = { newsletterJid };
	if (input.name !== undefined || input.newsletterName !== undefined) info.newsletterName = v.requireString(input.name ?? input.newsletterName, `${path}.name`, { allowEmpty: true });
	const serverMessageId = input.serverMessageId ?? input.serverId;
	if (serverMessageId !== undefined) {
		if (!Number.isInteger(serverMessageId) || serverMessageId < 0) throw new v.AdvancedMessageError('must be a non-negative integer', { path: `${path}.serverMessageId` });
		info.serverMessageId = serverMessageId;
	}
	return info;
};

/**
 * @param {object} input
 * @param {string[]} [input.mentions]         mentioned JIDs
 * @param {boolean|number} [input.forwarded]  true or a forwarding score (>= 1)
 * @param {object} [input.externalAdReply]    link preview card
 * @param {object} [input.newsletter]         { jid, name?, serverMessageId? } -> "forwarded from channel"
 * @param {number} [input.expiration]         disappearing timer in seconds
 * @param {object} [input.extra]              merged last, for any other ContextInfo field
 */
const makeContextInfo = (input = {}) => {
	v.requireObject(input, 'contextInfo');
	const ctx = {};
	if (input.mentions !== undefined) {
		v.requireArray(input.mentions, 'contextInfo.mentions').forEach((jid, index) => v.requireString(jid, `contextInfo.mentions[${index}]`));
		ctx.mentionedJid = [...new Set(input.mentions)];
	}
	if (input.forwarded !== undefined && input.forwarded !== false) {
		const score = input.forwarded === true ? 1 : input.forwarded;
		if (!Number.isInteger(score) || score < 1) throw new v.AdvancedMessageError('must be true or an integer >= 1', { path: 'contextInfo.forwarded' });
		ctx.isForwarded = true;
		ctx.forwardingScore = score;
	}
	if (input.externalAdReply !== undefined) ctx.externalAdReply = makeExternalAdReply(input.externalAdReply, 'contextInfo.externalAdReply');
	if (input.newsletter !== undefined) {
		ctx.forwardedNewsletterMessageInfo = makeNewsletterForwardInfo(input.newsletter, 'contextInfo.newsletter');
		ctx.isForwarded = true;
		ctx.forwardingScore = ctx.forwardingScore ?? 1;
	}
	if (input.expiration !== undefined) {
		if (!Number.isInteger(input.expiration) || input.expiration < 0) throw new v.AdvancedMessageError('must be a non-negative integer (seconds)', { path: 'contextInfo.expiration' });
		ctx.expiration = input.expiration;
	}
	if (input.extra !== undefined) Object.assign(ctx, v.requireObject(input.extra, 'contextInfo.extra'));
	return ctx;
};

module.exports = { makeContextInfo, makeExternalAdReply, makeNewsletterForwardInfo };
