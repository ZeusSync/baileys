'use strict';
/**
 * Unified parser for incoming button / list / native-flow replies.
 * Works on a WAMessage (`{ key, message }`) or a bare proto.Message and
 * unwraps ephemeral / viewOnce / document-with-caption containers.
 */
Object.defineProperty(exports, '__esModule', { value: true });

const WRAPPERS = ['ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension', 'documentWithCaptionMessage', 'editedMessage', 'botInvokeMessage', 'lottieStickerMessage'];

const unwrap = message => {
	let current = message;
	for (let depth = 0; current && depth < 6; depth++) {
		const wrapper = WRAPPERS.find(key => current[key]?.message);
		if (!wrapper) break;
		current = current[wrapper].message;
	}
	return current;
};

const safeJson = value => {
	if (typeof value !== 'string' || !value) return {};
	try {
		const parsed = JSON.parse(value);
		return parsed && typeof parsed === 'object' ? parsed : {};
	} catch {
		return {};
	}
};

/**
 * @returns {null | { type: 'buttons'|'template'|'list'|'native_flow', id: string|undefined, text: string|undefined, name?: string, params?: object, index?: number, cardIndex?: number, contextInfo?: object }}
 */
const parseInteractiveResponse = input => {
	const message = unwrap(input?.message ?? input);
	if (!message || typeof message !== 'object') return null;
	if (message.buttonsResponseMessage) {
		const r = message.buttonsResponseMessage;
		return { type: 'buttons', id: r.selectedButtonId || undefined, text: r.selectedDisplayText || undefined, contextInfo: r.contextInfo || undefined };
	}
	if (message.templateButtonReplyMessage) {
		const r = message.templateButtonReplyMessage;
		return {
			type: 'template', id: r.selectedId || undefined, text: r.selectedDisplayText || undefined,
			index: r.selectedIndex ?? undefined, cardIndex: r.selectedCarouselCardIndex ?? undefined, contextInfo: r.contextInfo || undefined,
		};
	}
	if (message.listResponseMessage) {
		const r = message.listResponseMessage;
		return { type: 'list', id: r.singleSelectReply?.selectedRowId || undefined, text: r.title || undefined, contextInfo: r.contextInfo || undefined };
	}
	if (message.interactiveResponseMessage) {
		const r = message.interactiveResponseMessage;
		const params = safeJson(r.nativeFlowResponseMessage?.paramsJson);
		return {
			type: 'native_flow', id: typeof params.id === 'string' ? params.id : undefined, text: r.body?.text || undefined,
			name: r.nativeFlowResponseMessage?.name || undefined, params, contextInfo: r.contextInfo || undefined,
		};
	}
	return null;
};

module.exports = { parseInteractiveResponse, unwrapMessage: unwrap };
