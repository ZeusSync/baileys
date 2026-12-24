Object.defineProperty(exports, "__esModule", { value: true });
exports.emitSyncActionResults = exports.processContactAction = void 0;
const WABinary_1 = require("../WABinary");
/**
 * Process contactAction and return events to emit.
 * Pure function - no side effects.
 */
const processContactAction = (action, id, logger) => {
    const results = [];
    if (!id) {
        logger?.warn({ hasFullName: !!action.fullName, hasLidJid: !!action.lidJid, hasPnJid: !!action.pnJid }, 'contactAction sync: missing id in index');
        return results;
    }
    const lidJid = action.lidJid;
    const idIsPn = (0, WABinary_1.isPnUser)(id);
    const phoneNumber = idIsPn ? id : action.pnJid || undefined;
    results.push({
        event: 'contacts.upsert',
        data: [
            {
                id,
                name: action.fullName || action.firstName || action.username || undefined,
                username: action.username || undefined,
                lid: lidJid || undefined,
                phoneNumber
            }
        ]
    });
    if (lidJid && (0, WABinary_1.isLidUser)(lidJid) && idIsPn) {
        results.push({
            event: 'lid-mapping.update',
            data: { lid: lidJid, pn: id }
        });
    }
    // the contact carries a username: learn it for the LID (the index is the LID, or the action names one)
    const usernameLid = (0, WABinary_1.isLidUser)(id) ? id : lidJid && (0, WABinary_1.isLidUser)(lidJid) ? lidJid : undefined;
    if (usernameLid && action.username) {
        results.push({
            event: 'username-mapping.update',
            data: { lid: usernameLid, username: action.username }
        });
    }
    return results;
};
exports.processContactAction = processContactAction;
const emitSyncActionResults = (ev, results) => {
    for (const result of results) {
        if (result.event === 'contacts.upsert') {
            ev.emit('contacts.upsert', result.data);
        }
        else if (result.event === 'username-mapping.update') {
            ev.emit('username-mapping.update', result.data);
        }
        else {
            ev.emit('lid-mapping.update', result.data);
        }
    }
};
exports.emitSyncActionResults = emitSyncActionResults;
