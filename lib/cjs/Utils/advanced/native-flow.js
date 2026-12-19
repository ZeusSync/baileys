'use strict';
/**
 * Native Flow button system.
 *
 * Buttons are described with a small declarative spec and serialized into
 * WAProto `InteractiveMessage.NativeFlowMessage.NativeFlowButton` objects
 * (`{ name, buttonParamsJson }`). Only button names already used by this
 * library (see message-builder.js `Button`) and the WhatsApp clients are
 * exposed as shorthands; anything else can be sent through the raw
 * `{ name, params }` form without the library guessing its schema.
 */
Object.defineProperty(exports, '__esModule', { value: true });

const v = require('./validators');

const deepCopy = value => (value === undefined ? undefined : structuredClone(value));

/** shorthand type -> native flow button name */
const BUTTON_TYPES = Object.freeze({
	reply: 'quick_reply',
	url: 'cta_url',
	call: 'cta_call',
	copy: 'cta_copy',
	list: 'single_select',
	location: 'send_location',
	address: 'address_message',
	reminder: 'cta_reminder',
	cancelReminder: 'cta_cancel_reminder',
});

const serializeRows = (rows, path, seenIds) => v.requireArray(rows, path, { min: 1 }).map((row, index) => {
	const rowPath = `${path}[${index}]`;
	v.requireObject(row, rowPath);
	const id = v.requireString(row.id, `${rowPath}.id`);
	if (seenIds.has(id)) throw new v.AdvancedMessageError(`duplicate row id "${id}"`, { path: `${rowPath}.id`, code: 'DUPLICATE_ID' });
	seenIds.add(id);
	return {
		header: v.optionalString(row.header, `${rowPath}.header`) ?? '',
		title: v.requireString(row.title, `${rowPath}.title`),
		description: v.optionalString(row.description, `${rowPath}.description`) ?? '',
		id,
	};
});

const serializeSections = (sections, path) => {
	const seenIds = new Set();
	return v.requireArray(sections, path, { min: 1 }).map((section, index) => {
		const sectionPath = `${path}[${index}]`;
		v.requireObject(section, sectionPath);
		return {
			title: v.optionalString(section.title, `${sectionPath}.title`) ?? '',
			highlight_label: v.optionalString(section.highlightLabel ?? section.highlight_label, `${sectionPath}.highlightLabel`) ?? '',
			rows: serializeRows(section.rows, `${sectionPath}.rows`, seenIds),
		};
	});
};

/**
 * Convert one button spec into `{ name, params }` (params still an object).
 * Accepted forms:
 *  - `{ type: 'reply', text, id }`
 *  - `{ type: 'url', text, url, merchantUrl?, webviewInteraction? }`
 *  - `{ type: 'call', text, phone }`
 *  - `{ type: 'copy', text, code, id? }`
 *  - `{ type: 'list', title, sections: [{ title, highlightLabel?, rows: [{ id, title, description?, header? }] }] }`
 *  - `{ type: 'location', text? }`
 *  - `{ type: 'address', text, id? }`
 *  - `{ type: 'reminder' | 'cancelReminder', text, id }`
 *  - `{ name, params }` raw native-flow button (params object or JSON string)
 *  - `{ id, text }` without type is treated as `reply` (matches AIRich/legacy style)
 */
const normalizeButton = (button, path = 'button') => {
	v.requireObject(button, path);
	if (button.name !== undefined && button.type === undefined) {
		const name = v.requireString(button.name, `${path}.name`);
		let params = button.params ?? button.buttonParamsJson ?? {};
		if (typeof params === 'string') {
			try {
				params = JSON.parse(params);
			} catch {
				throw new v.AdvancedMessageError('must be valid JSON', { path: `${path}.params`, code: 'INVALID_JSON' });
			}
		}
		v.requireObject(params, `${path}.params`);
		return { name, params, ids: typeof params.id === 'string' && params.id ? [params.id] : [] };
	}
	const type = button.type ?? (button.id !== undefined && button.text !== undefined ? 'reply' : undefined);
	switch (type) {
		case 'reply':
			const replyId = v.requireString(button.id, `${path}.id`);
			return { name: BUTTON_TYPES.reply, params: { display_text: v.requireString(button.text, `${path}.text`), id: replyId }, ids: [replyId] };
		case 'url': {
			const url = v.requireUrl(button.url, `${path}.url`);
			const params = { display_text: v.requireString(button.text, `${path}.text`), url, merchant_url: button.merchantUrl !== undefined ? v.requireUrl(button.merchantUrl, `${path}.merchantUrl`) : url };
			if (button.webviewInteraction !== undefined) params.webview_interaction = !!button.webviewInteraction;
			return { name: BUTTON_TYPES.url, params };
		}
		case 'call':
			return { name: BUTTON_TYPES.call, params: { display_text: v.requireString(button.text, `${path}.text`), phone_number: v.requirePhone(button.phone ?? button.phoneNumber, `${path}.phone`) } };
		case 'copy':
			const copyId = v.optionalString(button.id, `${path}.id`) ?? '';
			return { name: BUTTON_TYPES.copy, params: { display_text: v.requireString(button.text, `${path}.text`), copy_code: v.requireString(button.code ?? button.copyCode, `${path}.code`), id: copyId }, ids: copyId ? [copyId] : [] };
		case 'list':
			const sections = serializeSections(button.sections, `${path}.sections`);
			return { name: BUTTON_TYPES.list, params: { title: v.requireString(button.title ?? button.text, `${path}.title`), sections }, ids: sections.flatMap(section => section.rows.map(row => row.id)) };
		case 'location': {
			const text = v.optionalString(button.text, `${path}.text`);
			return { name: BUTTON_TYPES.location, params: text ? { display_text: text } : {} };
		}
		case 'address':
			const addressId = v.optionalString(button.id, `${path}.id`) ?? '';
			return { name: BUTTON_TYPES.address, params: { display_text: v.requireString(button.text, `${path}.text`), id: addressId }, ids: addressId ? [addressId] : [] };
		case 'reminder':
		case 'cancelReminder':
			const reminderId = v.requireString(button.id, `${path}.id`);
			return { name: BUTTON_TYPES[type], params: { display_text: v.requireString(button.text, `${path}.text`), id: reminderId }, ids: [reminderId] };
		default:
			throw new v.AdvancedMessageError(`unknown button type "${type}" (use one of ${Object.keys(BUTTON_TYPES).join(', ')} or { name, params })`, { path: `${path}.type`, code: 'UNKNOWN_BUTTON_TYPE' });
	}
};

/** Serialize button specs to WAProto NativeFlowButton objects, checking id uniqueness across button kinds. */
const serializeButtons = (buttons, path = 'buttons') => {
	// ids must be unique across every button kind (reply, list rows, reminder,
	// copy, address, raw): responses only carry the id, so a collision between
	// e.g. a list row and a quick reply would be ambiguous for onButtonResponse.
	const seenIds = new Set();
	return v.requireArray(buttons, path).map((button, index) => {
		const { name, params, ids = [] } = normalizeButton(button, `${path}[${index}]`);
		for (const id of ids) {
			if (seenIds.has(id)) throw new v.AdvancedMessageError(`duplicate button id "${id}"`, { path: `${path}[${index}].id`, code: 'DUPLICATE_ID' });
			seenIds.add(id);
		}
		return { name, buttonParamsJson: JSON.stringify(params) };
	});
};

const serializeMessageParams = (params, path = 'messageParams') => {
	if (params === undefined || params === null) return undefined;
	if (typeof params === 'string') {
		let parsed;
		try {
			parsed = JSON.parse(params);
		} catch {
			throw new v.AdvancedMessageError('must be valid JSON', { path, code: 'INVALID_JSON' });
		}
		v.requireObject(parsed, path);
		return JSON.stringify(parsed);
	}
	v.requireObject(params, path);
	return JSON.stringify(params);
};

/** Fluent builder producing button specs. Immutable output via toJSON(). */
class NativeFlow {
	constructor(buttons = []) {
		this._buttons = [];
		this._messageParams = undefined;
		for (const button of v.requireArray(buttons, 'buttons')) this.add(button);
	}
	add(button) {
		normalizeButton(button, `buttons[${this._buttons.length}]`);
		this._buttons.push(deepCopy(button));
		return this;
	}
	reply(text, id) { return this.add({ type: 'reply', text, id }); }
	url(text, url, options = {}) { return this.add({ type: 'url', text, url, ...options }); }
	call(text, phone) { return this.add({ type: 'call', text, phone }); }
	copy(text, code, id) { return this.add({ type: 'copy', text, code, id }); }
	list(title, sections) { return this.add({ type: 'list', title, sections }); }
	location(text) { return this.add({ type: 'location', text }); }
	address(text, id) { return this.add({ type: 'address', text, id }); }
	reminder(text, id) { return this.add({ type: 'reminder', text, id }); }
	cancelReminder(text, id) { return this.add({ type: 'cancelReminder', text, id }); }
	raw(name, params = {}) { return this.add({ name, params }); }
	setMessageParams(params) {
		serializeMessageParams(params);
		this._messageParams = deepCopy(params);
		return this;
	}
	get size() { return this._buttons.length; }
	clear() { this._buttons = []; return this; }
	toJSON() { return deepCopy(this._buttons); }
	/** WAProto NativeFlowMessage */
	serialize() {
		const messageParamsJson = serializeMessageParams(this._messageParams);
		return { buttons: serializeButtons(this._buttons), messageVersion: 1, ...(messageParamsJson ? { messageParamsJson } : {}) };
	}
}

module.exports = { BUTTON_TYPES, NativeFlow, normalizeButton, serializeButtons, serializeSections, serializeMessageParams };
