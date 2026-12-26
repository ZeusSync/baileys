"use strict";
/* Newsletter/channel extensions ported from MIT-licensed upstream code; see LICENSE for terms. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.makeNewsletterExtensions = exports.toNewsletterUserSettingInput = exports.toNewsletterServerIds = void 0;
const boom_1 = require("@hapi/boom");
const crypto_1 = require("crypto");
const index_js_1 = require("../../WAProto/index.cjs");
const Mex_1 = require("../Types/Mex");
const decode_wa_message_1 = require("../Utils/decode-wa-message");
const newsletter_status_1 = require("../Utils/newsletter-status");
const WABinary_1 = require("../WABinary");

const parseNewsletterMetadata = (result) => {
    if (typeof result !== 'object' || result === null) {
        return null;
    }
    if ('id' in result && typeof result.id === 'string') {
        return result;
    }
    if ('result' in result && typeof result.result === 'object' && result.result !== null && 'id' in result.result) {
        return result.result;
    }
    return null;
};

const NEWSLETTER_REACTION_SETTINGS = new Set(['ALL', 'BASIC', 'NONE', 'BLOCKLIST']);

const toNewsletterServerIds = (serverIds) => {
    const list = Array.isArray(serverIds) ? serverIds : [serverIds];
    if (!list.length) {
        throw new TypeError('a newsletter server id is required');
    }
    return list.map(id => (0, newsletter_status_1.toNewsletterServerId)(id));
};
const toNewsletterUserSettingInput = (jid, type, muted) => {
    if (typeof jid !== 'string' || !jid.endsWith('@newsletter')) {
        throw new TypeError(`${JSON.stringify(jid)} is not a newsletter jid`);
    }
    return {
        input: {
            newsletter_id: jid,
            type: type === 'FOLLOWER_NOTIFICATIONS' ? 'MUTE_FOLLOWER_ACTIVITY' : 'MUTE_ADMIN_ACTIVITY',
            value: muted ? 'ON' : 'OFF'
        }
    };
};
const decodeNewsletterPlaintext = (plaintextNode) => {
    if (!plaintextNode?.content) {
        return undefined;
    }
    const buffer = typeof plaintextNode.content === 'string'
        ? Buffer.from(plaintextNode.content, 'binary')
        : Buffer.from(plaintextNode.content);
    return index_js_1.proto.Message.decode(buffer).toJSON();
};
const decodeNewsletterMessageNodes = (parentNode, newsletterJid, logger) => {
    const messages = [];
    for (const child of (0, WABinary_1.getBinaryNodeChildren)(parentNode, 'message')) {
        const plaintextNode = (0, WABinary_1.getBinaryNodeChild)(child, 'plaintext');
        if (!plaintextNode?.content) {
            continue;
        }
        try {
            const fullMessage = index_js_1.proto.WebMessageInfo.fromObject({
                key: {
                    remoteJid: newsletterJid,
                    id: child.attrs.id || child.attrs.server_id,
                    fromMe: child.attrs.is_sender === 'true'
                },
                message: decodeNewsletterPlaintext(plaintextNode),
                messageTimestamp: child.attrs.t ? +child.attrs.t : undefined
            }).toJSON();
            if (child.attrs.server_id) {
                fullMessage.key.server_id = child.attrs.server_id;
            }
            const meta = (0, decode_wa_message_1.extractNewsletterMessageMeta)(child);
            if (meta) {
                fullMessage.newsletterMeta = meta;
                if (meta.adminProfile?.name) {
                    fullMessage.pushName = meta.adminProfile.name;
                }
            }
            messages.push(fullMessage);
        }
        catch (error) {
            logger?.error?.({ error }, 'Failed to decode newsletter message');
        }
    }
    return messages;
};

const makeNewsletterExtensions = ({ query, generateMessageTag, executeWMexQuery, newsletterUpdate, logger }) => {
    const fetchMyAddOns = async (options, type) => {
        const attrs = { limit: String(options.limit ?? 100) };
        if (type) {
            attrs.type = type;
        }
        if (options.jid) {
            attrs.jid = options.jid;
        }
        const result = await query({
            tag: 'iq',
            attrs: { id: generateMessageTag(), type: 'get', xmlns: 'newsletter', to: WABinary_1.S_WHATSAPP_NET },
            content: [{ tag: 'my_addons', attrs, content: undefined }]
        });
        const addOns = (0, WABinary_1.getBinaryNodeChild)(result, 'my_addons');
        if (!addOns) {
            return [];
        }
        return (0, WABinary_1.getBinaryNodeChildren)(addOns, 'messages').map((group) => ({
            jid: group.attrs?.jid,
            messages: (0, WABinary_1.getBinaryNodeChildren)(group, 'message').map((entry) => {
                const reaction = (0, WABinary_1.getBinaryNodeChild)(entry, 'reaction');
                const votes = (0, WABinary_1.getBinaryNodeChild)(entry, 'votes');
                return {
                    serverId: entry.attrs?.server_id ? Number(entry.attrs.server_id) : undefined,
                    reaction: reaction
                        ? { code: reaction.attrs?.code, t: reaction.attrs?.t ? Number(reaction.attrs.t) : undefined }
                        : undefined,
                    pollVote: votes
                        ? {
                            t: votes.attrs?.t ? Number(votes.attrs.t) : undefined,
                            hashes: (0, WABinary_1.getBinaryNodeChildren)(votes, 'vote').map(vote => Buffer.from(vote.content ?? []).toString('hex'))
                        }
                        : undefined
                };
            })
        }));
    };
    const newsletterUserSetting = async (jid, type, muted) => {
        const response = await executeWMexQuery(toNewsletterUserSettingInput(jid, type, muted), Mex_1.QueryIds.UPDATE_USER_SETTING, Mex_1.XWAPaths.xwa2_newsletter_update_user_setting);
        return {
            id: response?.id ?? jid,
            state: response?.state?.type
        };
    };
    return {
        newsletterUserSetting,
        newsletterSubscribed: async (options = {}) => {
            return executeWMexQuery({
                fetch_status_metadata: options.fetchStatusMetadata === true,
                fetch_wamo_sub: options.fetchWamoSub === true
            }, Mex_1.QueryIds.SUBSCRIBED, Mex_1.XWAPaths.xwa2_newsletter_subscribed);
        },
        newsletterUpdateUserSetting: (jid, type, value) => newsletterUserSetting(jid, type, value),
        newsletterUpdateReactions: async (jid, setting) => {
            const value = String(setting ?? '').toUpperCase();
            if (!NEWSLETTER_REACTION_SETTINGS.has(value)) {
                throw new boom_1.Boom(`reaction setting must be one of ${[...NEWSLETTER_REACTION_SETTINGS].join(', ')}`, { statusCode: 400, data: { setting } });
            }
            return await newsletterUpdate(jid, { settings: { reaction_codes: { value } } });
        },
        newsletterFetchMessageUpdates: async (jid, options = {}) => {
            const { count = 20, since, before, after } = options;
            const attrs = { count: String(count) };
            if (since !== undefined) {
                attrs.since = String(since);
            }
            if (before !== undefined) {
                attrs.before = String(before);
            }
            else if (after !== undefined) {
                attrs.after = String(after);
            }
            const result = await query({
                tag: 'iq',
                attrs: { id: generateMessageTag(), type: 'get', xmlns: 'newsletter', to: jid },
                content: [{ tag: 'message_updates', attrs, content: undefined }]
            });
            const updates = (0, WABinary_1.getBinaryNodeChild)(result, 'message_updates');
            const messages = updates && (0, WABinary_1.getBinaryNodeChild)(updates, 'messages');
            return {
                jid: messages?.attrs?.jid ?? jid,
                messages: messages ? decodeNewsletterMessageNodes(messages, messages.attrs?.jid ?? jid) : []
            };
        },
        newsletterQuestionResponses: async (jid, serverId, options = {}) => {
            const { count = 20, before, filter, searchText } = options;
            const attrs = { server_id: String(serverId), count: String(count) };
            if (before !== undefined) {
                attrs.before = String(before);
            }
            const content = [];
            if (filter) {
                content.push({ tag: 'filters', attrs: {}, content: [{ tag: filter, attrs: {}, content: undefined }] });
            }
            if (searchText) {
                content.push({ tag: 'search', attrs: { text: searchText }, content: undefined });
            }
            const result = await query({
                tag: 'iq',
                attrs: { id: generateMessageTag(), type: 'get', xmlns: 'newsletter', to: jid },
                content: [{ tag: 'question_responses', attrs, content: content.length ? content : undefined }]
            });
            const responses = (0, WABinary_1.getBinaryNodeChild)(result, 'question_responses');
            if (!responses) {
                return { jid, serverId: Number(serverId), responses: [] };
            }
            return {
                jid: result.attrs?.from ?? jid,
                serverId: responses.attrs?.server_id ? Number(responses.attrs.server_id) : Number(serverId),
                responses: (0, WABinary_1.getBinaryNodeChildren)(responses, 'question_response').map((entry) => {
                    const messageNode = (0, WABinary_1.getBinaryNodeChild)(entry, 'message');
                    const sender = (0, WABinary_1.getBinaryNodeChild)(entry, 'sender');
                    const picture = sender && (0, WABinary_1.getBinaryNodeChild)(sender, 'picture');
                    const flags = (0, WABinary_1.getBinaryNodeChild)(entry, 'flags');
                    const plaintext = messageNode && (0, WABinary_1.getBinaryNodeChild)(messageNode, 'plaintext');
                    return {
                        id: messageNode?.attrs?.id,
                        t: messageNode?.attrs?.t ? Number(messageNode.attrs.t) : undefined,
                        isSender: messageNode?.attrs?.is_sender === 'true',
                        responseServerId: messageNode?.attrs?.response_server_id,
                        sender: {
                            lid: sender?.attrs?.lid,
                            notifyName: sender?.attrs?.notify_name,
                            pictureDirectPath: picture?.attrs?.direct_path
                        },
                        replied: flags ? !!(0, WABinary_1.getBinaryNodeChild)(flags, 'replied') : false,
                        starred: flags ? !!(0, WABinary_1.getBinaryNodeChild)(flags, 'starred') : false,
                        message: decodeNewsletterPlaintext(plaintext)
                    };
                })
            };
        },
        newsletterMyAddOns: async (options = {}) => {
            return fetchMyAddOns(options, undefined);
        },
        newsletterStatusMyAddOns: async (options = {}) => {
            return fetchMyAddOns(options, 'status');
        },
        newsletterAdminCapabilities: async (jid) => {
            const response = await executeWMexQuery({ newsletter_id: jid }, Mex_1.QueryIds.ADMIN_CAPABILITIES, Mex_1.XWAPaths.xwa2_newsletter_admin_capabilities);
            return response?.capabilities ?? [];
        },
        newsletterEnforcements: async (jid, locale = 'en_US') => {
            const response = await executeWMexQuery({ newsletter_id: jid, locale }, Mex_1.QueryIds.ENFORCEMENTS, Mex_1.XWAPaths.xwa2_channel_enforcements);
            const mapBase = (entry) => ({
                enforcementId: entry?.enforcement_id,
                createdAt: entry?.enforcement_creation_time ? Number(entry.enforcement_creation_time) : undefined,
                violationCategory: entry?.enforcement_violation_category,
                source: entry?.enforcement_source,
                appealState: entry?.appeal_state,
                appealCreatedAt: entry?.appeal_creation_time ? Number(entry.appeal_creation_time) : undefined,
                appealReasonOptions: (entry?.appeal_reason_options ?? []).map((option) => ({
                    reason: option?.reason,
                    label: option?.label
                })),
                appealFormUrl: entry?.enforcement_extra_data?.ip_violation_report_data?.appeal_form_url,
                policy: entry?.enforcement_policy_information
                    ? {
                        headline: entry.enforcement_policy_information.headline,
                        subtitle: entry.enforcement_policy_information.subtitle,
                        overview: entry.enforcement_policy_information.overview,
                        explanation: entry.enforcement_policy_information.explanation,
                        adminDisclaimer: entry.enforcement_policy_information.admin_disclaimer
                    }
                    : undefined
            });
            const nested = (list) => (list ?? []).map(entry => mapBase(entry?.base_enforcement_data ?? entry));
            return {
                adminProfiles: (response?.admin_profiles ?? []).map(mapBase),
                profilePictureDeletions: (response?.profile_picture_deletions ?? []).map(mapBase),
                suspensions: (response?.suspensions ?? []).map(mapBase),
                violatingMessages: nested(response?.violating_messages),
                geoSuspensions: nested(response?.geosuspensions)
            };
        },
        newsletterReports: async (locale = 'en_US') => {
            const response = await executeWMexQuery({ locale }, Mex_1.QueryIds.CHANNEL_REPORTS, Mex_1.XWAPaths.xwa2_channels_reports);
            return response?.channels_reports ?? [];
        },
        newsletterAppealReport: async (reportId, reason) => {
            return executeWMexQuery({ report_id: String(reportId), reason }, Mex_1.QueryIds.CREATE_REPORT_APPEAL, Mex_1.XWAPaths.xwa2_create_channel_report_appeal_v2);
        },
        newsletterCanPostStatus: async (jid) => {
            const capabilities = await executeWMexQuery({ newsletter_id: jid }, Mex_1.QueryIds.ADMIN_CAPABILITIES, Mex_1.XWAPaths.xwa2_newsletter_admin_capabilities);
            const list = capabilities?.capabilities ?? [];
            return {
                canPost: list.includes('CHANNEL_STATUS_PRODUCER'),
                canPostMusic: list.includes('CHANNEL_STATUS_MUSIC'),
                capabilities: list
            };
        },
        newsletterAdminInfo: async (jid) => {
            const response = await executeWMexQuery({ newsletter_id: jid }, Mex_1.QueryIds.ADMIN_INFO, Mex_1.XWAPaths.xwa2_newsletter_admin_info);
            return {
                id: response?.id ?? jid,
                adminCount: response?.admin_count ?? 0,
                adminProfile: response?.admin_profile
                    ? {
                        id: response.admin_profile.id,
                        name: response.admin_profile.name,
                        picture: response.admin_profile.picture
                            ? {
                                id: response.admin_profile.picture.id,
                                directPath: response.admin_profile.picture.direct_path
                            }
                            : undefined
                    }
                    : undefined,
                adminProfilesEnabled: response?.admin_settings?.admin_profiles_enabled ?? false
            };
        },
        newsletterPollVoters: async (jid, serverId, options = {}) => {
            return executeWMexQuery({
                input: {
                    newsletter_id: jid,
                    server_id: String(serverId),
                    limit: options.limit ?? 100,
                    vote_hash: options.voteHash
                }
            }, Mex_1.QueryIds.POLL_VOTERS, Mex_1.XWAPaths.voter_list);
        },
        newsletterReactionSenders: async (jid, serverId) => {
            return executeWMexQuery({
                input: {
                    id: jid,
                    server_id: String(serverId)
                }
            }, Mex_1.QueryIds.REACTION_SENDER_LIST, Mex_1.XWAPaths.xwa2_newsletters_reaction_sender_list);
        },
        newsletterPinMessages: async (jid, serverIds) => {
            const messageIds = toNewsletterServerIds(serverIds);
            return executeWMexQuery({ newsletter_id: jid, input: { message_ids: messageIds } }, Mex_1.QueryIds.PIN_MESSAGES, Mex_1.XWAPaths.xwa2_newsletter_pin_messages);
        },
        newsletterUnpinMessages: async (jid, serverIds) => {
            const messageIds = toNewsletterServerIds(serverIds);
            return executeWMexQuery({ newsletter_id: jid, input: { message_ids: messageIds } }, Mex_1.QueryIds.UNPIN_MESSAGES, Mex_1.XWAPaths.xwa2_newsletter_unpin_messages);
        },
        newsletterLabelAiContent: async (jid, serverId, messageType = 'MESSAGE') => {
            return executeWMexQuery({
                newsletter_id: jid,
                server_id: String(serverId),
                message_type: messageType
            }, Mex_1.QueryIds.LABEL_AI_CONTENT, Mex_1.XWAPaths.xwa2_newsletter_label_ai_content);
        },
        newsletterLabelPaidPartnership: async (jid, serverId, messageType = 'MESSAGE') => {
            return executeWMexQuery({
                newsletter_id: jid,
                server_id: String(serverId),
                message_type: messageType
            }, Mex_1.QueryIds.PAID_PARTNERSHIP_LABEL, Mex_1.XWAPaths.xwa2_newsletter_label_paid_partnership);
        },
        newsletterCreateAdminInvite: async (jid, userJid) => {
            return executeWMexQuery({ newsletter_id: jid, user_id: userJid }, Mex_1.QueryIds.CREATE_ADMIN_INVITE, Mex_1.XWAPaths.xwa2_newsletter_admin_invite_create);
        },
        newsletterRevokeAdminInvite: async (jid, userJid) => {
            return executeWMexQuery({ newsletter_id: jid, user_id: userJid }, Mex_1.QueryIds.REVOKE_ADMIN_INVITE, Mex_1.XWAPaths.xwa2_newsletter_admin_invite_revoke);
        },
        newsletterAcceptAdminInvite: async (jid) => {
            return executeWMexQuery({ newsletter_id: jid }, Mex_1.QueryIds.ACCEPT_ADMIN_INVITE, Mex_1.XWAPaths.xwa2_newsletter_admin_invite_accept);
        },
        newsletterDirectoryList: async (options = {}) => {
            return executeWMexQuery({
                fetch_status_metadata: options.fetchStatusMetadata ?? false,
                input: {
                    view: options.view ?? 'RECOMMENDED',
                    filters: {
                        country_codes: options.countryCodes ?? [],
                        categories: options.categories ?? []
                    },
                    limit: options.limit ?? 20,
                    start_cursor: options.cursorToken
                }
            }, Mex_1.QueryIds.DIRECTORY_LIST, Mex_1.XWAPaths.xwa2_newsletters_directory_list);
        },
        newsletterDirectorySearch: async (searchText, options = {}) => {
            return executeWMexQuery({
                fetch_status_metadata: options.fetchStatusMetadata ?? false,
                input: {
                    search_text: searchText,
                    categories: options.categories ?? [],
                    limit: options.limit ?? 20,
                    start_cursor: options.cursorToken
                }
            }, Mex_1.QueryIds.DIRECTORY_SEARCH, Mex_1.XWAPaths.xwa2_newsletters_directory_search);
        },
        newsletterDirectoryCategories: async (options = {}) => {
            return executeWMexQuery({
                fetch_status_metadata: options.fetchStatusMetadata ?? false,
                input: {
                    categories: options.categories ?? [],
                    country_code: options.countryCode || undefined,
                    per_category_limit: options.perCategoryLimit ?? 10
                }
            }, Mex_1.QueryIds.DIRECTORY_CATEGORIES, Mex_1.XWAPaths.xwa2_newsletters_directory_category_preview);
        },
        newsletterSendPollVote: async (jid, parentServerId, options) => {
            const names = Array.isArray(options) ? options : [options];
            const votes = names.map(name => ({
                tag: 'vote',
                attrs: {},
                content: (0, crypto_1.createHash)('sha256').update(String(name), 'utf-8').digest()
            }));
            const messageId = generateMessageTag();
            await query({
                tag: 'message',
                attrs: {
                    to: jid,
                    id: messageId,
                    type: 'poll',
                    server_id: String(parentServerId)
                },
                content: [
                    { tag: 'meta', attrs: { polltype: 'vote' } },
                    { tag: 'votes', attrs: {}, content: votes }
                ]
            });
            return { id: messageId };
        },
        newsletterInsights: async (jid, options = {}) => {
            return executeWMexQuery({
                input: {
                    newsletter_id: jid,
                    metrics: options.metrics ?? ['NET_FOLLOWS', 'UNFOLLOWS']
                }
            }, Mex_1.QueryIds.INSIGHTS, Mex_1.XWAPaths.xwa2_newsletter_admin_insights);
        },
        newsletterFollowers: async (jid, options = {}) => {
            return executeWMexQuery({
                input: {
                    newsletter_id: jid,
                    count: options.count ?? 100
                }
            }, Mex_1.QueryIds.FOLLOWERS, Mex_1.XWAPaths.xwa2_newsletter_followers);
        },
        newsletterPendingAdminInvites: async (jid) => {
            const response = await executeWMexQuery({ newsletter_id: jid }, Mex_1.QueryIds.PENDING_ADMIN_INVITES, Mex_1.XWAPaths.pending_admin_invites);
            return (response?.pending_admin_invites ?? []).map((invite) => ({
                id: invite?.user?.id,
                phoneNumber: invite?.user?.pn
            }));
        },
        newsletterQuestionResponseState: async (jid, serverId, responseServerId, state) => {
            return executeWMexQuery({
                newsletter_id: jid,
                server_id: String(serverId),
                response_server_id: String(responseServerId),
                state
            }, Mex_1.QueryIds.QUESTION_RESPONSE_STATE, Mex_1.XWAPaths.xwa2_newsletter_question_response_state_update);
        },
        newsletterRecommended: async (options = {}) => {
            return executeWMexQuery({
                fetch_status_metadata: options.fetchStatusMetadata ?? false,
                input: {
                    limit: options.limit ?? 20,
                    country_codes: options.countryCodes ?? []
                }
            }, Mex_1.QueryIds.RECOMMENDED, Mex_1.XWAPaths.xwa2_newsletters_recommended);
        },
        newsletterSimilar: async (jid, options = {}) => {
            return executeWMexQuery({
                fetch_status_metadata: options.fetchStatusMetadata ?? false,
                input: {
                    newsletter_id: jid,
                    limit: options.limit ?? 20,
                    country_codes: options.countryCodes ?? []
                }
            }, Mex_1.QueryIds.SIMILAR, Mex_1.XWAPaths.xwa2_newsletters_similar);
        },
        newsletterSearch: async (searchText, limit = 20, startCursor = null) => {
            const variables = { query: searchText, limit };
            if (startCursor) {
                variables.start_cursor = startCursor;
            }
            return executeWMexQuery(variables, Mex_1.QueryIds.SEARCH, Mex_1.XWAPaths.xwa2_newsletters_search);
        },
        newsletterFollowingList: async (startCursor = null, limit = 20) => {
            const variables = { limit };
            if (startCursor) {
                variables.start_cursor = startCursor;
            }
            return executeWMexQuery(variables, Mex_1.QueryIds.FOLLOWING_LIST, Mex_1.XWAPaths.xwa2_newsletter_following);
        },
        newsletterViewStats: async (jid, serverId) => {
            return query({
                tag: 'iq',
                attrs: {
                    id: generateMessageTag(),
                    type: 'get',
                    xmlns: 'newsletter',
                    to: jid
                },
                content: [
                    {
                        tag: 'message_updates',
                        attrs: { count: '1', server_id: String(serverId) }
                    }
                ]
            });
        },
        newsletterMetadataDetailed: async (type, key, options = {}) => {
            const inputType = String(type).toUpperCase();
            const variables = {
                fetch_creation_time: options.fetchCreationTime ?? true,
                fetch_full_image: options.fetchFullImage ?? inputType !== 'INVITE',
                fetch_viewer_metadata: options.fetchViewerMetadata ?? true,
                fetch_pinned_messages: options.fetchPinnedMessages ?? false,
                fetch_status_metadata: options.fetchStatusMetadata ?? false,
                fetch_wamo_sub: options.fetchWamoSub ?? false,
                input: {
                    key,
                    type: inputType,
                    ...(options.viewRole ? { view_role: options.viewRole } : {})
                }
            };
            const result = await executeWMexQuery(variables, Mex_1.QueryIds.METADATA, Mex_1.XWAPaths.xwa2_newsletter_metadata);
            return parseNewsletterMetadata(result);
        },
        newsletterFetchMessagesByKey: async (type, key, count = 20, after, before) => {

            const messagesAttrs = {
                count: count.toString(),
                type,
                [type === 'jid' ? 'jid' : 'key']: key
            };
            if (after) {
                messagesAttrs.after = after.toString();
            }
            if (before) {
                messagesAttrs.before = before.toString();
            }
            const result = await query({
                tag: 'iq',
                attrs: {
                    id: generateMessageTag(),
                    type: 'get',
                    xmlns: 'newsletter',
                    to: WABinary_1.S_WHATSAPP_NET
                },
                content: [
                    {
                        tag: 'messages',
                        attrs: messagesAttrs
                    }
                ]
            });

            const messagesNode = (0, WABinary_1.getBinaryNodeChild)(result, 'messages');
            if (!messagesNode) {
                return [];
            }

            const newsletterJid = messagesNode.attrs.jid || (type === 'jid' ? key : undefined);
            return decodeNewsletterMessageNodes(messagesNode, newsletterJid, logger);
        }
    };
};

exports.toNewsletterServerIds = toNewsletterServerIds;
exports.toNewsletterUserSettingInput = toNewsletterUserSettingInput;
exports.makeNewsletterExtensions = makeNewsletterExtensions;
