"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.makePrivacyMethods = void 0;
const Mex_1 = require("../Types/Mex");
/**
 * Privacy / text-status (About) methods over MEX (w:mex).
 * `executeWMexQuery` is the bound helper from chats.js:
 * (variables, queryId, dataPath) => Promise<data[dataPath]>.
 * These complement, and do not replace, the IQ-based
 * fetchPrivacySettings / update*Privacy methods in chats.js.
 */
const makePrivacyMethods = (executeWMexQuery) => {
    /**
     * Fetch privacy settings for a user via MEX.
     * `features` optionally limits the requested privacy features,
     * e.g. ['LAST_SEEN', 'ONLINE', 'PROFILE_PHOTO', 'STATUS',
     * 'READ_RECEIPTS', 'GROUPS', 'CALLS', 'SCREENSHOT', 'LIVE_LOCATION'].
     * Returns the raw `xwa2_fetch_wa_users` payload.
     */
    const getPrivacySettings = (jid, features = null) => {
        const users = [{ jid, ...(features ? { privacy_features: features } : {}) }];
        return executeWMexQuery({ users }, Mex_1.QueryIds.GET_PRIVACY_SETTINGS, Mex_1.XWAPaths.xwa2_fetch_wa_users);
    };
    /**
     * Set a privacy setting via MEX.
     * Features: "LAST_SEEN", "ONLINE", "PROFILE_PHOTO", "STATUS",
     * "READ_RECEIPTS", "GROUPS", "CALLS", "SCREENSHOT", "LIVE_LOCATION".
     * Settings: "ALL", "CONTACTS", "CONTACT_BLACKLIST", "NONE".
     */
    const setPrivacySetting = (feature, setting) => executeWMexQuery({ feature, setting }, Mex_1.QueryIds.SET_PRIVACY_SETTING, Mex_1.XWAPaths.xwa2_privacy_feature_update);
    /** Update own text status (About) via MEX, optionally with an emoji. */
    const updateTextStatus = (text, emoji = null) => {
        const input = { text };
        if (emoji) {
            input.emoji = { content: emoji };
        }
        return executeWMexQuery({ text_status_input: input }, Mex_1.QueryIds.UPDATE_TEXT_STATUS, Mex_1.XWAPaths.xwa2_text_status_update);
    };
    /**
     * Fetch text statuses (About) for a list of JIDs via MEX.
     * `lastUpdateTime` is sent as `last_update_time` for every JID.
     */
    const getTextStatusList = (jids, lastUpdateTime = null) => {
        const input = jids.map(jid => ({ jid, last_update_time: lastUpdateTime }));
        return executeWMexQuery({ input }, Mex_1.QueryIds.GET_TEXT_STATUS_LIST, Mex_1.XWAPaths.xwa2_text_status_list);
    };
    return {
        getPrivacySettings,
        setPrivacySetting,
        updateTextStatus,
        getTextStatusList
    };
};
exports.makePrivacyMethods = makePrivacyMethods;
