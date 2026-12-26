"use strict";
/* Order/product/event/poll-result message builders for sendMessage.
   Defaults stay honest: fresh order id/token, the sending account as
   seller/business owner, and no invented forwarding attribution. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildPollResultMessage = exports.buildEventMessage = exports.buildProductMessage = exports.buildOrderMessage = void 0;
const crypto_1 = require("crypto");
const drop = (object) => {
    for (const key of Object.keys(object)) {
        if (object[key] === undefined || object[key] === null) {
            delete object[key];
        }
    }
    return object;
};
const toSeconds = (value, fallback) => {
    if (value === undefined || value === null) {
        return fallback;
    }
    if (value instanceof Date) {
        return Math.floor(value.getTime() / 1000);
    }
    const num = Number(value);
    if (!Number.isFinite(num)) {
        throw new TypeError('time must be a Date, seconds, or milliseconds');
    }
    // values past 2100 in seconds are really milliseconds
    return num > 4102444800 ? Math.floor(num / 1000) : Math.floor(num);
};
/**
 * conn.sendMessage(jid, { orderMessage: { orderTitle, message, itemCount,
 *   totalAmount1000, totalCurrencyCode, thumbnail, status, surface } })
 * orderId/token/sellerJid default to a fresh id, a fresh token, and the
 * sending account; pass them explicitly to reference a real catalog order.
 */
const ORDER_STATUS = { INQUIRY: 1, ACCEPTED: 2, DECLINED: 3 };
const ORDER_SURFACE = { CATALOG: 1 };
const enumValue = (value, table, fallback) => {
    if (typeof value === 'number') return value;
    return table[String(value || '').toUpperCase()] ?? fallback;
};
const buildOrderMessage = (data = {}, { userJid } = {}) => {
    const thumbnail = data.thumbnail ?? data.jpegThumbnail;
    return drop({
        orderId: data.orderId ? String(data.orderId) : (0, crypto_1.randomBytes)(8).toString('hex').toUpperCase(),
        thumbnail: Buffer.isBuffer(thumbnail) ? thumbnail : undefined,
        itemCount: data.itemCount ?? 0,
        status: enumValue(data.status, ORDER_STATUS, ORDER_STATUS.ACCEPTED),
        surface: enumValue(data.surface, ORDER_SURFACE, ORDER_SURFACE.CATALOG),
        message: data.message,
        orderTitle: data.orderTitle ?? data.title,
        sellerJid: data.sellerJid || userJid,
        token: data.token ? String(data.token) : (0, crypto_1.randomBytes)(24).toString('base64'),
        totalAmount1000: data.totalAmount1000 ?? (data.totalAmount !== undefined ? Math.round(Number(data.totalAmount) * 1000) : 0),
        totalCurrencyCode: (data.totalCurrencyCode || data.currencyCode || 'IDR').toUpperCase(),
        messageVersion: data.messageVersion ?? 2
    });
};
exports.buildOrderMessage = buildOrderMessage;
/**
 * Interactive product card, same shape the xbails handler produced.
 * productImage must already be an uploaded imageMessage (or undefined);
 * the sendMessage path uploads data.thumbnail before calling this.
 */
const buildProductMessage = (data = {}, productImage, { userJid } = {}) => {
    const {
        title,
        description,
        productId,
        retailerId,
        url,
        body = '',
        footer = '',
        buttons = [],
        priceAmount1000 = null,
        currencyCode = 'IDR'
    } = data;
    const product = drop({
        productImage,
        productId,
        title,
        description,
        currencyCode: String(currencyCode).toUpperCase(),
        priceAmount1000: priceAmount1000 ?? (data.priceAmount !== undefined ? Math.round(Number(data.priceAmount) * 1000) : undefined),
        retailerId,
        url,
        productImageCount: productImage ? 1 : 0
    });
    if (!buttons.length) {
        // plain catalog card: the shape WhatsApp renders in groups and chats.
        // viewOnce+interactive with zero native-flow buttons is relayed but
        // never shown by the client (live-tested 2026-12-26).
        return {
            productMessage: {
                product,
                businessOwnerJid: data.businessOwnerJid || userJid,
                body: body || undefined,
                footer: footer || undefined
            }
        };
    }
    return {
        viewOnceMessage: {
            message: {
                interactiveMessage: {
                    body: { text: body },
                    footer: { text: footer },
                    header: {
                        title,
                        hasMediaAttachment: !!productImage,
                        productMessage: {
                            product,
                            businessOwnerJid: data.businessOwnerJid || userJid
                        }
                    },
                    nativeFlowMessage: { buttons }
                }
            }
        }
    };
};
exports.buildProductMessage = buildProductMessage;
/**
 * conn.sendMessage(jid, { eventMessage: { name, description, startTime,
 *   endTime, location, joinLink, isCanceled, extraGuestsAllowed } })
 * Times accept Date, seconds, or milliseconds. No location is invented
 * when the caller does not give one.
 */
const buildEventMessage = (data = {}) => {
    if (!data.name) {
        throw new TypeError('eventMessage needs a name');
    }
    const startTime = toSeconds(data.startTime ?? data.startDate, Math.floor(Date.now() / 1000));
    const endTime = toSeconds(data.endTime ?? data.endDate, startTime + 3600);
    return drop({
        isCanceled: data.isCanceled ?? data.isCancelled ?? false,
        name: data.name,
        description: data.description,
        location: data.location,
        joinLink: data.joinLink || undefined,
        startTime,
        endTime,
        extraGuestsAllowed: data.extraGuestsAllowed !== false,
        isScheduleCall: data.isScheduleCall ?? false
    });
};
exports.buildEventMessage = buildEventMessage;
/**
 * conn.sendMessage(jid, { pollResultMessage: { name, pollVotes:
 *   [{ optionName, optionVoteCount }] } })
 * Forwarded-newsletter attribution is only added when the caller passes a
 * real newsletter { newsletterJid, newsletterName, serverMessageId }.
 */
const buildPollResultMessage = (data = {}) => {
    const votes = data.pollVotes || data.votes || [];
    if (!data.name || !Array.isArray(votes) || votes.length === 0) {
        throw new TypeError('pollResultMessage needs a name and at least one pollVotes entry');
    }
    const newsletter = data.newsletter;
    return drop({
        name: data.name,
        pollVotes: votes.map(vote => ({
            optionName: String(vote.optionName ?? vote.name ?? ''),
            optionVoteCount: String(vote.optionVoteCount ?? vote.count ?? 0)
        })),
        // WhatsApp only renders a poll-result snapshot with forwarded
        // context; without it the message relays but never shows.
        // Newsletter attribution stays caller-supplied and honest.
        contextInfo: drop({
            isForwarded: true,
            forwardingScore: 1,
            forwardedNewsletterMessageInfo: newsletter?.newsletterJid
                ? drop({
                    newsletterName: newsletter.newsletterName,
                    newsletterJid: newsletter.newsletterJid,
                    serverMessageId: newsletter.serverMessageId,
                    contentType: newsletter.contentType
                })
                : undefined
        })
    });
};
exports.buildPollResultMessage = buildPollResultMessage;
