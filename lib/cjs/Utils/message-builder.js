/**
 * Do not remove this watermark.
 *
 * NIXCODE - Advanced WhatsApp Interactive Message Builder
 * Built for creating buttons, carousels, native flows,
 * and AI rich response payloads using Baileys with
 * fluent chaining, flexible payload customization,
 * and scalable architecture for modern bot development.
 *
 * Runtime:
 * - Baileys: @whiskeysockets/baileys (latest)
 *
 * Created by Nixel
 * Contributors: ~ Ahmad tumbuh kembang
 *
 * WhatsApp: wa.me/6285188349341
 * Channel: https://whatsapp.com/channel/0029VbCV1ck8fewpdNb2TY2k
 *
 * Copyright (c) 2026 Nixel
 *
 * Permission is granted to use and modify this library
 * for personal or commercial projects.
 *
 * Reuploading, reselling, relicensing, or redistributing
 * this library as a standalone product is prohibited.
 *
 * Do not claim this project as your own original work.
 */
'use strict';

const crypto = require('crypto');
const dns = require('dns');
const net = require('net');
const { spawn } = require('child_process');
const { Readable } = require('stream');
const { generateWAMessageFromContent, prepareWAMessageMedia } = require('./messages');
const { generateMessageIDV2 } = require('./generics');

const VERSION = '4.7';

function extractIE(text, { extract = true, hyperlink = true, citation = true, latex = true } = {}) {
	if (!extract) return { text, ie: [], inline_entities: [] };

	const createIE = (type, item) => {
		if (type === 'hyperlink') {
			return {
				key: item.key,
				metadata: {
					display_name: item.text,
					is_trusted: item.is_trusted,
					url: item.url,
					__typename: 'GenAIInlineLinkItem',
				},
			};
		}
		if (type === 'citation') {
			return {
				key: item.key,
				metadata: {
					reference_id: item.reference_id,
					reference_url: item.url,
					reference_title: item.url,
					reference_display_name: item.url,
					sources: [],
					__typename: 'GenAISearchCitationItem',
				},
			};
		}
		if (type === 'latex') {
			return {
				key: item.key,
				metadata: {
					latex_expression: item.text,
					latex_image: {
						url: item.url,
						width: Number(item.width) || 100,
						height: Number(item.height) || 100,
					},
					font_height: Number(item.font_height) || 83.333333333333,
					padding: Number(item.padding) || 15,
					__typename: 'GenAILatexItem',
				},
			};
		}
	};

	const ie = [];
	const inline_entities = [];
	let result = '';
	let last = 0;
	let citationIndex = 1;
	let hyperlinkIndex = 0;
	let latexIndex = 0;
	const stack = [];

	for (let i = 0; i < text.length; i++) {
		if (text[i] === '[' && text[i - 1] !== '\\') {
			stack.push(i);
			continue;
		}
		if (text[i] !== ']' || (text[i + 1] !== '(' && text[i + 1] !== '<')) continue;
		const start = stack.pop();
		if (start == null) continue;

		const open = text[i + 1];
		const close = open === '(' ? ')' : '>';
		const type = open === '(' ? 'link' : 'latex';
		let end = i + 2;
		let depth = 1;
		while (end < text.length && depth) {
			if (text[end] === open && text[end - 1] !== '\\') depth++;
			else if (text[end] === close && text[end - 1] !== '\\') depth--;
			end++;
		}
		if (depth) continue;

		const raw = text.slice(start + 1, i).trim();
		let url = text.slice(i + 2, end - 1).trim();
		let key;
		let tag;
		let data;

		if (type === 'latex') {
			if (!latex) continue;
			const [content = '', width = null, height = null, font_height = null, padding = null] = raw.split('|');
			key = `NIXEL_LATEX_${latexIndex++}`;
			tag = `{{${key}}}${content || 'image'}{{/${key}}}`;
			data = { type: 'latex', ie: { key, text: content, url, width, height, font_height, padding } };
		} else if (raw) {
			if (!hyperlink) continue;
			const trusted = !url.startsWith('!');
			if (!trusted) url = url.slice(1);
			key = `NIXEL_HYPERLINK_${hyperlinkIndex++}`;
			tag = `{{${key}}}${url}{{/${key}}}`;
			data = { type: 'hyperlink', ie: { key, text: raw, url, is_trusted: trusted } };
		} else {
			if (!citation) continue;
			key = `NIXEL_CITATION_${citationIndex - 1}`;
			tag = `{{${key}}}${url}{{/${key}}}`;
			data = { type: 'citation', ie: { reference_id: citationIndex++, key, text: '', url } };
		}

		result += text.slice(last, start) + tag;
		last = end;
		ie.push(data);
		const entity = createIE(data.type, data.ie);
		if (entity) inline_entities.push(entity);
		i = end - 1;
	}

	result += text.slice(last);
	return { text: result, ie, inline_entities };
}

async function waitAllPromises(input) {
	const isPromise = value => value && typeof value.then === 'function';
	const isObject = value => value && typeof value === 'object';
	const deep = async value => {
		if (isPromise(value)) return deep(await value);
		if (Array.isArray(value)) return Promise.all(value.map(deep));
		if (isObject(value)) {
			const entries = await Promise.all(Object.entries(value).map(async ([key, item]) => [key, await deep(item)]));
			return Object.fromEntries(entries);
		}
		return value;
	};
	return deep(await input);
}

class AIRichError extends Error {
	constructor(message, code, meta = {}) {
		super(message);
		this.name = 'AIRichError';
		this.code = code;
		Object.assign(this, meta);
	}
}

class ItemNotFoundError extends AIRichError {
	constructor(id, availableIds = []) {
		super(`Item id "${id}" not found${availableIds.length ? ` (available: ${availableIds.join(', ')})` : ' (no items have an id yet)'}`, 'ITEM_NOT_FOUND', { id, availableIds });
		this.name = 'ItemNotFoundError';
	}
}

class DuplicateIdError extends AIRichError {
	constructor(id) {
		super(`Item id "${id}" already exists`, 'DUPLICATE_ID', { id });
		this.name = 'DuplicateIdError';
	}
}

class InvalidTargetError extends AIRichError {
	constructor(message, meta = {}) {
		super(message, 'INVALID_TARGET', meta);
		this.name = 'InvalidTargetError';
	}
}

class ContentValidationError extends AIRichError {
	constructor(message, meta = {}) {
		super(message, 'CONTENT_VALIDATION', meta);
		this.name = 'ContentValidationError';
	}
}

function loadSharp() {
	try {
		const loaded = require('sharp');
		return loaded.default || loaded;
	} catch (error) {
		if (error.code === 'MODULE_NOT_FOUND' && /Cannot find module ['"]sharp['"]/.test(error.message)) return undefined;
		throw error;
	}
}


const FETCH_DEFAULT_TIMEOUT_MS = 30_000;
const FETCH_DEFAULT_MAX_BYTES = 100 * 1024 * 1024;

const isPrivateIPv4 = ip => {
	const [a, b] = ip.split('.').map(Number);
	return a === 0 || a === 10 || a === 127
		|| (a === 100 && b >= 64 && b <= 127) // CGNAT 100.64.0.0/10
		|| (a === 169 && b === 254) // link-local
		|| (a === 172 && b >= 16 && b <= 31)
		|| (a === 192 && (b === 0 || b === 88 || b === 168))
		|| (a === 198 && (b === 18 || b === 19 || b === 51))
		|| (a === 203 && b === 0)
		|| a >= 224; // multicast + reserved + broadcast
};

const isPrivateIP = ip => {
	const version = net.isIP(ip);
	if (version === 4) return isPrivateIPv4(ip);
	if (version !== 6) return false;
	const lower = ip.toLowerCase();
	if (lower === '::1' || lower === '::') return true;
	const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/) || lower.match(/^::(\d+\.\d+\.\d+\.\d+)$/);
	if (mapped) return isPrivateIPv4(mapped[1]);
	const first = parseInt(lower.split(':')[0] || '0', 16);
	return (first & 0xffc0) === 0xfe80 // fe80::/10 link-local
		|| (first & 0xfe00) === 0xfc00 // fc00::/7 unique local
		|| (first & 0xff00) === 0xff00 // ff00::/8 multicast
		|| lower.startsWith('2001:db8:') // documentation
		|| lower.startsWith('64:ff9b:'); // NAT64 embeds an IPv4 target
};

/**
 * SSRF guard for server-side media fetching: only http(s), no private /
 * loopback / link-local hosts (literal or DNS-resolved), checked again on
 * every redirect hop. Note this cannot fully prevent DNS-rebinding TOCTOU;
 * it blocks the straightforward internal-address targets.
 */
const assertFetchableUrl = async (value, { allowPrivateHosts = false } = {}) => {
	let url;
	try {
		url = new URL(value);
	} catch {
		throw Object.assign(new Error(`Invalid media URL: ${value}`), { code: 'FETCH_INVALID_URL' });
	}
	if (url.protocol !== 'http:' && url.protocol !== 'https:') {
		throw Object.assign(new Error(`Refusing to fetch non-http(s) media URL: ${url.protocol}`), { code: 'FETCH_INVALID_URL' });
	}
	if (allowPrivateHosts) return url;
	const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
	const blocked = () => Object.assign(new Error(`Refusing to fetch private/internal media host: ${host}`), { code: 'FETCH_PRIVATE_HOST' });
	if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.home.arpa') || !host.includes('.') && !net.isIP(host)) {
		throw blocked();
	}
	if (net.isIP(host)) {
		if (isPrivateIP(host)) throw blocked();
		return url;
	}
	const addresses = await dns.promises.lookup(host, { all: true, verbatim: true });
	if (!addresses.length || addresses.some(({ address }) => isPrivateIP(address))) throw blocked();
	return url;
};

class Toolkit {
	static extractIE(text, options = {}) {
		return extractIE(text, options);
	}

	static async resize(buffer, x, y, fit = 'cover') {
		const sharp = loadSharp();
		if (sharp) {
			return sharp(buffer)
				.resize(x, y, { fit, position: 'center', background: { r: 0, g: 0, b: 0, alpha: 0 } })
				.png()
				.toBuffer();
		}
		try {
			const jimp = require('jimp');
			const image = await jimp.Jimp.read(buffer);
			return image.resize({ w: x, h: y, mode: jimp.ResizeStrategy.BILINEAR }).getBuffer('image/png');
		} catch (error) {
			if (error.code !== 'MODULE_NOT_FOUND' || !/Cannot find module ['"]jimp['"]/.test(error.message)) throw error;
			throw new Error('Toolkit.resize requires the optional "sharp" or "jimp" package');
		}
	}

	static async waitAllPromises(input) {
		return waitAllPromises(input);
	}

	/**
	 * Download a URL into a Buffer with SSRF/DoS guards: http(s) only, private
	 * and internal hosts blocked (also after redirects), a timeout, and a size
	 * cap enforced while streaming. Pass { allowPrivateHosts: true } only for
	 * URLs you fully control. Errors carry a `code` (FETCH_PRIVATE_HOST,
	 * FETCH_TIMEOUT, FETCH_TOO_LARGE, FETCH_HTTP_ERROR, FETCH_INVALID_URL);
	 * with the legacy default `silent: true` they collapse to an empty Buffer.
	 */
	static async fetchBuffer(url, options = {}, { silent = true, timeoutMs = FETCH_DEFAULT_TIMEOUT_MS, maxBytes = FETCH_DEFAULT_MAX_BYTES, allowPrivateHosts = false, maxRedirects = 5 } = {}) {
		try {
			if (!(timeoutMs > 0) || Number.isNaN(timeoutMs)) throw new TypeError('timeoutMs must be a positive number (Infinity for no timeout)');
			if (!Number.isInteger(maxBytes) || maxBytes <= 0) throw new TypeError('maxBytes must be a positive integer');
			let current = await assertFetchableUrl(url, { allowPrivateHosts });
			let method = options.method || 'GET';
			let body = options.body;
			for (let hop = 0; ; hop++) {
				const controller = new AbortController();
				const timer = Number.isFinite(timeoutMs) ? setTimeout(() => controller.abort(Object.assign(new Error(`Timed out fetching media after ${timeoutMs}ms`), { code: 'FETCH_TIMEOUT' })), timeoutMs) : undefined;
				const onUserAbort = () => controller.abort(options.signal?.reason);
				if (options.signal?.aborted) onUserAbort();
				else options.signal?.addEventListener?.('abort', onUserAbort, { once: true });
				let response;
				try {
					response = await fetch(current, { ...options, method, body, redirect: 'manual', signal: controller.signal });
				} catch (error) {
					if (controller.signal.aborted && controller.signal.reason?.code === 'FETCH_TIMEOUT') throw controller.signal.reason;
					throw error;
				} finally {
					clearTimeout(timer);
					options.signal?.removeEventListener?.('abort', onUserAbort);
				}
				if ([301, 302, 303, 307, 308].includes(response.status) && response.headers.get('location')) {
					await response.body?.cancel?.().catch(() => {});
					if (hop >= maxRedirects) throw Object.assign(new Error(`Too many redirects fetching media (>${maxRedirects})`), { code: 'FETCH_TOO_MANY_REDIRECTS' });
					if (response.status === 303 || ((response.status === 301 || response.status === 302) && method !== 'GET' && method !== 'HEAD')) {
						method = 'GET';
						body = undefined;
					}
					current = await assertFetchableUrl(new URL(response.headers.get('location'), current).href, { allowPrivateHosts });
					continue;
				}
				if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status} fetching media`), { code: 'FETCH_HTTP_ERROR', status: response.status });
				const declared = Number(response.headers.get('content-length'));
				if (Number.isFinite(declared) && declared > maxBytes) {
					await response.body?.cancel?.().catch(() => {});
					throw Object.assign(new Error(`Media is ${declared} bytes, over the ${maxBytes} byte limit`), { code: 'FETCH_TOO_LARGE' });
				}
				if (!response.body?.getReader) {
					const buffer = Buffer.from(await response.arrayBuffer());
					if (buffer.length > maxBytes) throw Object.assign(new Error(`Media exceeds the ${maxBytes} byte limit`), { code: 'FETCH_TOO_LARGE' });
					return buffer;
				}
				const reader = response.body.getReader();
				const chunks = [];
				let total = 0;
				for (;;) {
					const { done, value } = await reader.read();
					if (done) break;
					total += value.length;
					if (total > maxBytes) {
						await reader.cancel().catch(() => {});
						throw Object.assign(new Error(`Media exceeds the ${maxBytes} byte limit`), { code: 'FETCH_TOO_LARGE' });
					}
					chunks.push(Buffer.from(value));
				}
				return Buffer.concat(chunks, total);
			}
		} catch (error) {
			if (silent) return Buffer.alloc(0);
			throw error;
		}
	}

	static async toUrl(client, path, mediaType = 'document') {
		if (!path) throw new Error('Url or buffer needed');
		const media = await prepareWAMessageMedia(
			{ [mediaType]: Buffer.isBuffer(path) ? path : { url: path } },
			{ upload: client.waUploadToServer, jid: '@newsletter' }
		);
		return Object.values(media)[0]?.url;
	}

	/**
	 * Resolve media to a WhatsApp-hosted URL (or buffer/base64). External URLs
	 * are passed through untouched by default: downloading arbitrary URLs
	 * server-side is an SSRF/DoS surface, so re-hosting them on the WhatsApp
	 * CDN is opt-in via { resolveUrl: true } (guarded fetch: timeout, size
	 * cap, private hosts blocked, errors thrown instead of silently dropped).
	 * Requesting result 'buffer'/'base64' or resize also downloads, guarded
	 * the same way. WhatsApp CDN URLs pass through unless resolveWAUrl is set.
	 */
	static async resolveMedia(client, media, mediaType = 'image', { resolveUrl = false, resolveWAUrl = false, result = 'url', resize = false, width = 300, height = 300, fetchTimeoutMs, fetchMaxBytes, allowPrivateHosts = false } = {}) {
		const isUrl = value => /^https?:\/\/.+/i.test(value);
		const isWAUrl = value => {
			try {
				const host = new URL(value).hostname.toLowerCase();
				return host === 'whatsapp.net' || host.endsWith('.whatsapp.net');
			} catch {
				return false;
			}
		};
		const download = async value => {
			const buffer = await Toolkit.fetchBuffer(value, {}, { silent: false, timeoutMs: fetchTimeoutMs, maxBytes: fetchMaxBytes, allowPrivateHosts });
			if (!buffer.length) throw Object.assign(new Error(`Downloaded media is empty: ${value}`), { code: 'FETCH_EMPTY' });
			return buffer;
		};

		if (Array.isArray(media)) {
			return Promise.all(media.map(item => Toolkit.resolveMedia(client, item, mediaType, { resolveUrl, resolveWAUrl, result, resize, width, height, fetchTimeoutMs, fetchMaxBytes, allowPrivateHosts })));
		}

		if (typeof media === 'string' && isUrl(media)) {
			if (isWAUrl(media)) {
				// already hosted by WhatsApp: keep it unless a re-upload or non-url result is requested
				if (!resolveWAUrl && result === 'url' && !resize) return media;
				media = await download(media);
			} else if (!resolveUrl && result === 'url' && !resize) {
				return media;
			} else {
				media = await download(media);
			}
		}

		if (typeof media === 'string' && !isUrl(media)) media = Buffer.from(media, 'base64');
		if (!Buffer.isBuffer(media) || !media.length) return;
		if (resize) media = await Toolkit.resize(media, width, height);
		if (result === 'buffer') return media;
		if (result === 'base64') return media.toString('base64');
		return Toolkit.toUrl(client, media, mediaType);
	}

	static getMp4Duration(buffer, { silent = true } = {}) {
		try {
			if (!Buffer.isBuffer(buffer) || buffer.length < 8) throw new Error('Invalid buffer');
			let offset = 0;
			while (offset < buffer.length - 8) {
				const size = buffer.readUInt32BE(offset);
				if (size < 8 || offset + size > buffer.length) throw new Error('Invalid atom size');
				const type = buffer.toString('ascii', offset + 4, offset + 8);
				if (type === 'moov') {
					let moovOffset = offset + 8;
					const moovEnd = offset + size;
					while (moovOffset < moovEnd - 8) {
						const childSize = buffer.readUInt32BE(moovOffset);
						if (childSize < 8 || moovOffset + childSize > moovEnd) throw new Error('Invalid child atom size');
						if (buffer.toString('ascii', moovOffset + 4, moovOffset + 8) === 'mvhd') {
							const version = buffer.readUInt8(moovOffset + 8);
							const timescale = buffer.readUInt32BE(moovOffset + (version === 0 ? 20 : 32));
							const duration = version === 0
								? buffer.readUInt32BE(moovOffset + 24)
								: Number(buffer.readBigUInt64BE(moovOffset + 36));
							if (!timescale) throw new Error('Invalid timescale');
							return duration / timescale;
						}
						moovOffset += childSize;
					}
				}
				offset += size;
			}
			throw new Error('No mvhd found');
		} catch (error) {
			if (silent) return 0;
			throw error;
		}
	}

	static async getMp4Preview(videoBuffer, { time, result = 'buffer', resize = true, width = 300, height = 300, silent = true } = {}) {
		const fail = error => {
			if (silent) return result === 'base64' ? '' : Buffer.alloc(0);
			throw error;
		};
		try {
			if (!Buffer.isBuffer(videoBuffer) || !videoBuffer.length) throw new Error('Invalid or empty video buffer');
			const seek = time ?? Math.min(Toolkit.getMp4Duration(videoBuffer) * 0.2, 10);
			const child = spawn('ffmpeg', ['-ss', String(seek), '-i', 'pipe:0', '-vframes', '1', '-vcodec', 'png', '-f', 'image2pipe', 'pipe:1']);
			const chunks = [];
			let stderr = '';
			child.stdout.on('data', chunk => chunks.push(chunk));
			child.stderr.on('data', chunk => { if (stderr.length < 8192) stderr += chunk.toString(); });
			const output = await new Promise((resolve, reject) => {
				child.once('error', reject);
				child.stdin.once('error', reject);
				child.once('close', code => code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`ffmpeg exited with code ${code}: ${stderr}`)));
				child.stdin.end(videoBuffer);
			});
			if (!output.length) throw new Error('ffmpeg returned empty preview');
			const image = resize ? await Toolkit.resize(output, width, height) : output;
			return result === 'base64' ? image.toString('base64') : image;
		} catch (error) {
			return fail(error);
		}
	}

	static stringifyEscaped(obj) {
		return JSON.stringify(obj).replace(/[\u007f-\uffff]/g, character => '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0'));
	}
}

class BaseBuilder {
	constructor() {
		this._title = '';
		this._subtitle = '';
		this._body = '';
		this._footer = '';
		this._contextInfo = {};
		this._extraPayload = {};
	}

	setTitle(value) {
		if (typeof value !== 'string') throw new TypeError('Title must be a string');
		this._title = value;
		return this;
	}
	setSubtitle(value) {
		if (typeof value !== 'string') throw new TypeError('Subtitle must be a string');
		this._subtitle = value;
		return this;
	}
	setBody(value) {
		if (typeof value !== 'string') throw new TypeError('Body must be a string');
		this._body = value;
		return this;
	}
	setFooter(value) {
		if (typeof value !== 'string') throw new TypeError('Footer must be a string');
		this._footer = value;
		return this;
	}
	setContextInfo(value) {
		if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TypeError('ContextInfo must be a plain object');
		this._contextInfo = value;
		return this;
	}
	addPayload(value) {
		if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TypeError('Payload must be a plain object');
		Object.assign(this._extraPayload, value);
		return this;
	}
}

class Button extends BaseBuilder {
	#client;

	constructor(client) {
		super();
		if (!client) throw new Error('Socket is required');
		this.#client = client;
		this._buttons = [];
		this._data = undefined;
		this._currentSelectionIndex = -1;
		this._currentSectionIndex = -1;
		this._params = {};
	}
	static paramsList = {
		limited_time_offer: { text: 'string', url: 'string', copy_code: 'string', expiration_time: 'number' },
		bottom_sheet: { in_thread_buttons_limit: 'number', divider_indices: ['number'], list_title: 'string', button_title: 'string' },
		tap_target_configuration: { title: 'string', description: 'string', canonical_url: 'string', domain: 'string', buttonIndex: 'number' },
	};

	loadFrom(msg) {
		if (!msg?.interactiveMessage) throw new Error('interactiveMessage not found');
		const { interactiveMessage: source, ...extraPayload } = msg;
		this._title = source.header?.title || '';
		this._subtitle = source.header?.subtitle || '';
		this._body = source.body?.text || '';
		this._footer = source.footer?.text || '';
		this._contextInfo = source.contextInfo || {};
		this._extraPayload = extraPayload;
		this._buttons = Array.isArray(source.nativeFlowMessage?.buttons)
			? source.nativeFlowMessage.buttons.map(button => ({
					...button,
					buttonParamsJson: typeof button.buttonParamsJson === 'string' ? button.buttonParamsJson : JSON.stringify(button.buttonParamsJson || {}),
				}))
			: [];
		const header = source.header || {};
		this._data = header.imageMessage ? { imageMessage: header.imageMessage }
			: header.videoMessage ? { videoMessage: header.videoMessage }
				: header.documentMessage ? { documentMessage: header.documentMessage }
					: header.productMessage ? { productMessage: header.productMessage } : undefined;
		try {
			const params = source.nativeFlowMessage?.messageParamsJson;
			this._params = typeof params === 'string' ? JSON.parse(params || '{}') : { ...(params || {}) };
		} catch {
			this._params = {};
		}
		this._currentSelectionIndex = this._buttons.findLastIndex(button => button.name === 'single_select');
		if (this._currentSelectionIndex !== -1) {
			try {
				const params = JSON.parse(this._buttons[this._currentSelectionIndex].buttonParamsJson || '{}');
				this._currentSectionIndex = Array.isArray(params.sections) && params.sections.length ? params.sections.length - 1 : -1;
			} catch {
				this._currentSelectionIndex = -1;
				this._currentSectionIndex = -1;
			}
		}
		return this;
	}

	setImage(path, options = {}) {
		if (!path) throw new Error('Url or buffer needed');
		this._data = { image: Buffer.isBuffer(path) ? path : { url: path }, ...options };
		return this;
	}
	setDocument(path, options = {}) {
		if (!path) throw new Error('Url or buffer needed');
		this._data = { document: Buffer.isBuffer(path) ? path : { url: path }, ...options };
		return this;
	}
	setMedia(value) {
		if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Media must be a plain object');
		this._data = value;
		return this;
	}
	clearButtons() {
		this._buttons = [];
		return this;
	}
	setParams(value) {
		this._params = value;
		return this;
	}
	addButton(name, params) {
		this._buttons.push({ name, buttonParamsJson: typeof params === 'string' ? params : JSON.stringify(params) });
		return this;
	}
	makeRow(header = '', title = '', description = '', id = '') {
		if (this._currentSelectionIndex === -1 || this._currentSectionIndex === -1) throw new Error('You need to create a selection and a section first');
		const button = this._buttons[this._currentSelectionIndex];
		const params = JSON.parse(button.buttonParamsJson);
		params.sections[this._currentSectionIndex].rows.push({ header, title, description, id });
		button.buttonParamsJson = JSON.stringify(params);
		return this;
	}
	makeSection(title = '', highlight_label = '') {
		if (this._currentSelectionIndex === -1) throw new Error('You need to create a selection first');
		const button = this._buttons[this._currentSelectionIndex];
		const params = JSON.parse(button.buttonParamsJson);
		params.sections.push({ title, highlight_label, rows: [] });
		this._currentSectionIndex = params.sections.length - 1;
		button.buttonParamsJson = JSON.stringify(params);
		return this;
	}
	addSelection(title, options = {}) {
		this._buttons.push({ name: 'single_select', buttonParamsJson: JSON.stringify({ title, sections: [], ...options }) });
		this._currentSelectionIndex = this._buttons.length - 1;
		this._currentSectionIndex = -1;
		return this;
	}
	addReply(display_text = '', id = '', options = {}) { return this.addButton('quick_reply', { display_text, id, ...options }); }
	addCall(display_text = '', id = '', options = {}) { return this.addButton('cta_call', { display_text, id, ...options }); }
	addReminder(display_text = '', id = '', options = {}) { return this.addButton('cta_reminder', { display_text, id, ...options }); }
	addCancelReminder(display_text = '', id = '', options = {}) { return this.addButton('cta_cancel_reminder', { display_text, id, ...options }); }
	addAddress(display_text = '', id = '', options = {}) { return this.addButton('address_message', { display_text, id, ...options }); }
	addLocation(options = {}) { return this.addButton('send_location', options); }
	addUrl(display_text = '', url = '', webview_interaction = false, options = {}) {
		return this.addButton('cta_url', { display_text, url, webview_interaction, ...options });
	}
	addCopy(display_text = '', copy_code = '', options = {}) { return this.addButton('cta_copy', { display_text, copy_code, ...options }); }

	async toCard() {
		return {
			body: { text: this._body },
			footer: { text: this._footer },
			header: {
				title: this._title,
				subtitle: this._subtitle,
				hasMediaAttachment: !!this._data,
				...(this._data ? await prepareWAMessageMedia(this._data, { upload: this.#client.waUploadToServer }).catch(error => {
					if (String(error).includes('Invalid media type')) return this._data;
					throw error;
				}) : {}),
			},
			nativeFlowMessage: { messageParamsJson: JSON.stringify(this._params), buttons: this._buttons },
		};
	}
	async build(jid, { messageId, ...options } = {}) {
		return generateWAMessageFromContent(jid, {
			...this._extraPayload,
			interactiveMessage: { ...(await this.toCard()), contextInfo: this._contextInfo },
		}, { messageId: messageId || generateMessageIDV2(), ...options });
	}
	async send(jid, { messageId, additionalNodes = [], ...options } = {}) {
		const msg = await this.build(jid, { messageId, ...options });
		await this.#client.relayMessage(msg.key.remoteJid, msg.message, {
			messageId: msg.key.id,
			additionalNodes: [{ tag: 'biz', attrs: {}, content: [{ tag: 'interactive', attrs: { type: 'native_flow', v: '1' }, content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }] }] }, ...additionalNodes],
			...options,
		});
		return msg;
	}
}

class ButtonV2 extends BaseBuilder {
	#client;
	constructor(client) {
		super();
		if (!client) throw new Error('Socket is required');
		this.#client = client;
		this._image = undefined;
		this._data = undefined;
		this._buttons = [];
	}
	loadFrom(msg) {
		if (!msg?.buttonsMessage) throw new Error('buttonsMessage not found');
		const { buttonsMessage: source, ...extraPayload } = msg;
		const location = source.locationMessage || {};
		this._title = location.name || '';
		this._subtitle = location.address || '';
		this._body = source.contentText || '';
		this._footer = source.footerText || '';
		this._contextInfo = source.contextInfo || {};
		this._extraPayload = extraPayload;
		this._buttons = Array.isArray(source.buttons) ? source.buttons.map(button => ({
			...button,
			...(button.nativeFlowInfo ? { nativeFlowInfo: { ...button.nativeFlowInfo, paramsJson: typeof button.nativeFlowInfo.paramsJson === 'string' ? button.nativeFlowInfo.paramsJson : JSON.stringify(button.nativeFlowInfo.paramsJson || {}) } } : {}),
		})) : [];
		this._image = location.jpegThumbnail || undefined;
		this._data = Object.fromEntries(Object.entries(source).filter(([key]) => !['contentText', 'footerText', 'contextInfo', 'buttons', 'headerType', 'locationMessage', 'viewOnce'].includes(key)));
		if (!Object.keys(this._data).length) this._data = undefined;
		return this;
	}
	addButton(displayText = '', buttonId = crypto.randomUUID()) {
		this._buttons.push({ buttonId, buttonText: { displayText }, type: 1 });
		return this;
	}
	addRawButton(value) {
		if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Buttons must be a plain object');
		this._buttons.push(value);
		return this;
	}
	setRawThumbnail(value) {
		if (!value) throw new Error('Thumbnail needed');
		this._image = { base64: value, is_raw: true };
		return this;
	}
	setThumbnail(value) {
		if (!value) throw new Error('Url or buffer needed');
		this._image = value;
		return this;
	}
	setMedia(value) {
		if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Media must be a plain object');
		this._data = value;
		return this;
	}
	async build(jid, { messageId, ...options } = {}) {
		const thumbnail = this._image?.is_raw ? this._image.base64
			: this._image ? await Toolkit.resize(Buffer.isBuffer(this._image) ? this._image : await Toolkit.fetchBuffer(this._image, {}, { silent: false }), 300, 300)
				: null;
		return generateWAMessageFromContent(jid, {
			...this._extraPayload,
			buttonsMessage: {
				contentText: this._body,
				footerText: this._footer,
				...(this._data || {
					headerType: 6,
					locationMessage: { degreesLatitude: 0, degreesLongitude: 0, name: this._title, address: this._subtitle, jpegThumbnail: thumbnail },
				}),
				viewOnce: true,
				contextInfo: this._contextInfo,
				buttons: [...this._buttons],
			},
		}, { messageId: messageId || generateMessageIDV2(), ...options });
	}
	async send(jid, { messageId, additionalNodes = [], ...options } = {}) {
		if (!this._buttons.length) throw new Error('ButtonV2 requires at least one button');
		const msg = await this.build(jid, { messageId, ...options });
		await this.#client.relayMessage(msg.key.remoteJid, msg.message, {
			messageId: msg.key.id,
			additionalNodes: [{ tag: 'biz', attrs: {}, content: [{ tag: 'interactive', attrs: { type: 'native_flow', v: '1' }, content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }] }] }, ...additionalNodes],
			...options,
		});
		return msg;
	}
}

class Carousel extends BaseBuilder {
	#client;
	constructor(client) {
		super();
		if (!client) throw new Error('Socket is required');
		this.#client = client;
		this._cards = [];
	}
	loadFrom(msg) {
		if (!msg?.interactiveMessage) throw new Error('interactiveMessage not found');
		const { interactiveMessage: source, ...extraPayload } = msg;
		this._body = source.body?.text || '';
		this._footer = source.footer?.text || '';
		this._contextInfo = source.contextInfo || {};
		this._extraPayload = extraPayload;
		this._cards = Array.isArray(source.carouselMessage?.cards) ? source.carouselMessage.cards.map(card => ({
			...card,
			header: { ...(card.header || {}), hasMediaAttachment: !!card.header?.hasMediaAttachment },
			body: { text: card.body?.text || '' },
			footer: { text: card.footer?.text || '' },
			nativeFlowMessage: {
				...(card.nativeFlowMessage || {}),
				buttons: Array.isArray(card.nativeFlowMessage?.buttons) ? card.nativeFlowMessage.buttons.map(button => ({
					...button,
					buttonParamsJson: typeof button.buttonParamsJson === 'string' ? button.buttonParamsJson : JSON.stringify(button.buttonParamsJson || {}),
				})) : [],
				messageParamsJson: typeof card.nativeFlowMessage?.messageParamsJson === 'string' ? card.nativeFlowMessage.messageParamsJson : JSON.stringify(card.nativeFlowMessage?.messageParamsJson || {}),
			},
		})) : [];
		return this;
	}
	addCard(card) {
		const cards = Array.isArray(card) ? card : [card];
		for (const [index, item] of cards.entries()) {
			if (!item?.header?.hasMediaAttachment) throw new Error(`Card [${this._cards.length + index}] must include an image or video in header`);
		}
		this._cards.push(...cards);
		return this;
	}
	build(jid, { messageId, ...options } = {}) {
		return generateWAMessageFromContent(jid, {
			...this._extraPayload,
			interactiveMessage: {
				header: { hasMediaAttachment: false },
				body: { text: this._body },
				footer: { text: this._footer },
				contextInfo: this._contextInfo,
				carouselMessage: { cards: this._cards },
			},
		}, { messageId: messageId || generateMessageIDV2(), ...options });
	}
	async send(jid, { messageId, additionalNodes = [], ...options } = {}) {
		const msg = this.build(jid, { messageId, ...options });
		await this.#client.relayMessage(msg.key.remoteJid, msg.message, {
			messageId: msg.key.id,
			additionalNodes: [{ tag: 'biz', attrs: {}, content: [{ tag: 'interactive', attrs: { type: 'native_flow', v: '1' }, content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }] }] }, ...additionalNodes],
			...options,
		});
		return msg;
	}
}

class AIRich extends BaseBuilder {
	#client;
	constructor(client, { dynamic = true, unsupportedTypeAlert = true } = {}) {
		super();
		if (!client) throw new Error('Socket is required');
		this.#client = client;
		this._nodes = [];
		this._idIndex = new Map();
		this._unsupportedTypeAlert = !!unsupportedTypeAlert;
		this._dynamic = !!dynamic;
		this._responseId = crypto.randomUUID();
		this._botResponseId = crypto.randomUUID();
		this._lastMessageKey = null;
		this._buttonMap = new Map();
	}
	loadFrom(msg) {
		if (!msg) throw new Error('AI Rich message needed');
		const message = msg.message ?? msg;
		const rich = message?.botForwardedMessage?.message?.richResponseMessage
			|| message?.botForwardedMessage?.richResponseMessage
			|| message?.richResponseMessage;
		if (!rich) throw new Error('richResponseMessage not found');
		this._title = message.messageContextInfo?.botMetadata?.messageDisclaimerText ?? '';
		this._contextInfo = structuredClone(rich.contextInfo ?? {});
		const subs = Array.isArray(rich.submessages) ? structuredClone(rich.submessages) : [];
		let sections = [];
		try {
			const unified = rich.unifiedResponse?.data && JSON.parse(Buffer.from(rich.unifiedResponse.data, 'base64').toString('utf8'));
			if (Array.isArray(unified?.sections)) sections = structuredClone(unified.sections);
		} catch {}
		this._nodes = [];
		this._idIndex = new Map();
		for (let i = 0; i < Math.max(sections.length, subs.length); i++) this._nodes.push({ id: null, section: sections[i] ?? null, submessage: subs[i] ?? null });
		this._extraPayload = {};
		for (const [key, value] of Object.entries(message)) {
			if (!['messageContextInfo', 'botForwardedMessage', 'richResponseMessage'].includes(key)) this._extraPayload[key] = structuredClone(value);
		}
		return this;
	}
	setResponseId(id) { if (typeof id !== 'string') throw new TypeError('ID must be a string'); this._responseId = id; return this; }
	refreshResponseId() { this._responseId = crypto.randomUUID(); return this; }
	setBotResponseId(id) { if (typeof id !== 'string') throw new TypeError('ID must be a string'); this._botResponseId = id; return this; }
	refreshBotResponseId() { this._botResponseId = crypto.randomUUID(); return this; }
	createAlert(type) { return this._unsupportedTypeAlert ? { messageType: 2, messageText: `[ UNSUPPORTED_TYPE - ${type}]` } : undefined; }
	static newLayout(name, data, extra = {}) {
		return { ...extra, view_model: { [Array.isArray(data) ? 'primitives' : 'primitive']: data, __typename: `GenAI${name}LayoutViewModel` } };
	}
	static generateVerificationMetadata() {
		const signatureMaterial = Buffer.from(`NIXEL.MessageBuilderV${VERSION}-VerificationSignature.Metadata`);
		const certificateMaterial = Buffer.from(`NIXEL.MessageBuilderV${VERSION}-CertificateChain.Metadata`);
		return {
			proofs: [{
				version: 1,
				useCase: 1,
				signature: Buffer.concat([signatureMaterial, crypto.randomBytes(64 - signatureMaterial.length)]).toString('base64'),
				certificateChain: [684, 892].map(size => Buffer.concat([certificateMaterial, crypto.randomBytes(size - certificateMaterial.length)]).toString('base64')),
			}],
		};
	}
	static tokenizer(code, lang = 'javascript') {
		const keywords = new Set(('break case catch continue debugger delete do else finally for function if return switch this throw try typeof var void while with true false null undefined class const let super extends yield static async await import export').split(' '));
		const blocks = [];
		const pattern = /(\/\/[^\n]*|#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|[A-Za-z_$][\w$]*|\s+|.)/g;
		for (const match of code.matchAll(pattern)) {
			const token = match[0];
			let type = 0;
			if (/^(\/\/|#)/.test(token)) type = 5;
			else if (/^["'`]/.test(token)) type = 3;
			else if (/^\d/.test(token)) type = 4;
			else if (keywords.has(token)) type = 1;
			else if (/^[A-Za-z_$]/.test(token) && /^\s*\(/.test(code.slice(match.index + token.length))) type = 2;
			const previous = blocks[blocks.length - 1];
			if (previous?.highlightType === type) previous.codeContent += token;
			else blocks.push({ codeContent: token, highlightType: type });
		}
		const types = ['DEFAULT', 'KEYWORD', 'METHOD', 'STR', 'NUMBER', 'COMMENT'];
		return {
			codeBlock: blocks,
			unified_codeBlock: blocks.map(block => ({ content: block.codeContent, type: types[block.highlightType] })),
		};
	}
	static toTableMetadata(arr, options = {}) {
		if (!Array.isArray(arr) || !arr.every(row => Array.isArray(row) && row.every(cell => typeof cell === 'string'))) throw new TypeError('Table must be a nested array of strings');
		const [header = [], ...rows] = arr;
		const width = Math.max(header.length, ...rows.map(row => row.length));
		const normalized = [header, ...rows].map(row => [...row, ...Array(width - row.length).fill('')]);
		const unified_rows = normalized.map((row, index) => {
			// The WhatsApp client renders table cells as plain strings: objects are shown
			// as raw JSON in the unified response and become empty strings in
			// AIRichResponseTableRow.items (repeated string), so markdown is resolved to text here.
			const cells = row.map(cell => extractIE(cell, options).text);
			return { is_header: index === 0, cells };
		});
		return {
			title: '',
			rows: unified_rows.map(row => ({ items: row.cells, ...(row.is_header ? { isHeading: true } : {}) })),
			unified_rows,
		};
	}
	_makeNode(id, section, submessage) { return { id: id ?? null, section: section ?? null, submessage: submessage ?? null }; }
	_registerId(node, id) {
		if (id == null || id === '') return;
		if (typeof id !== 'string') throw new ContentValidationError('Item id must be a string', { id });
		if (this._idIndex.has(id)) throw new DuplicateIdError(id);
		node.id = id;
		this._idIndex.set(id, node);
	}
	_unregisterId(node) { if (node?.id && this._idIndex.get(node.id) === node) this._idIndex.delete(node.id); }
	hasId(id) { return typeof id === 'string' && this._idIndex.has(id); }
	getIds() { return [...this._idIndex.keys()]; }
	peek(id) {
		const node = this._idIndex.get(id);
		return node ? { id: node.id, section: node.section, submessage: node.submessage } : null;
	}
	_getNode(id) {
		if (typeof id !== 'string' || !id) throw new ContentValidationError('Item id must be a non-empty string', { id });
		const node = this._idIndex.get(id);
		if (!node) throw new ItemNotFoundError(id, this.getIds());
		return node;
	}
	_resolveTarget(target) {
		if (Array.isArray(target)) {
			if (target.length < 1 || target.length > 2) throw new ContentValidationError('Target must be id or [id, offset]', { target });
			const [id, offset = 0] = target;
			if (typeof id !== 'string' || !id || !Number.isInteger(offset)) throw new ContentValidationError('Target must contain a non-empty id and integer offset', { target });
			return { id, offset };
		}
		if (typeof target !== 'string' || !target) throw new ContentValidationError('Target must be a non-empty id or [id, offset]', { target });
		return { id: target, offset: 0 };
	}
	_resolveNodeIndex(target) {
		const { id, offset } = this._resolveTarget(target);
		const node = this._getNode(id);
		const base = this._nodes.indexOf(node);
		if (base < 0) throw new InvalidTargetError(`Item id "${id}" is not in the node list`, { id });
		const index = base + offset;
		if (index < 0 || index >= this._nodes.length) throw new InvalidTargetError(`Target "${id}" resolves outside the node list`, { id, offset, index });
		return { id, offset, index };
	}
	assignId(index, id) {
		if (!Number.isInteger(index) || index < 0 || index >= this._nodes.length) throw new InvalidTargetError(`Node index ${index} is out of range`, { index });
		const node = this._nodes[index];
		if (node.id) throw new AIRichError(`Node at index ${index} already has id "${node.id}"`, 'ALREADY_HAS_ID', { index, id: node.id });
		this._registerId(node, id);
		return this;
	}
	delete(target) {
		const { index } = this._resolveNodeIndex(target);
		const [node] = this._nodes.splice(index, 1);
		this._unregisterId(node);
		return this;
	}
	_validateSections(section) {
		const sections = Array.isArray(section) ? section : [section];
		if (!sections.length || sections.some(item => !item || typeof item !== 'object' || Array.isArray(item))) throw new ContentValidationError('Sections must contain plain objects');
		return sections;
	}
	_validateSubmessages(submessage) {
		if (submessage == null) return [];
		const items = Array.isArray(submessage) ? submessage : [submessage];
		if (items.some(item => !item || typeof item !== 'object' || Array.isArray(item))) throw new ContentValidationError('Submessages must contain plain objects');
		return items;
	}
	_addContent(section, submessage, { id, replace, insertAt } = {}) {
		const hasReplace = replace !== undefined && replace !== null && replace !== '';
		const hasInsert = insertAt !== undefined && insertAt !== null && insertAt !== '';
		if (hasReplace && hasInsert) throw new ContentValidationError('replace and insertAt cannot be used together');
		const sections = section == null ? [] : this._validateSections(section);
		const submessages = this._validateSubmessages(submessage);
		if (!sections.length && !submessages.length) throw new ContentValidationError('At least one section or submessage is required');
		const nodeCount = sections.length || submessages.length;
		if (id != null && id !== '' && nodeCount !== 1) throw new ContentValidationError('One id can only be assigned to one node');
		if (submessages.length && sections.length && submessages.length !== sections.length && submessages.length !== 1) throw new ContentValidationError('Section and submessage count must match');
		const newNodes = sections.length
			? sections.map((item, index) => this._makeNode(index === 0 ? id : null, item, submessages.length ? submessages.length === 1 ? submessages[0] : submessages[index] : null))
			: submessages.map((item, index) => this._makeNode(index === 0 ? id : null, null, item));
		if (id && this._idIndex.has(id) && !(hasReplace && this._resolveTarget(replace).id === id)) throw new DuplicateIdError(id);
		if (hasReplace) {
			if (newNodes.length !== 1) throw new ContentValidationError('replace only supports adding exactly one node');
			const { index } = this._resolveNodeIndex(replace);
			const oldNode = this._nodes[index];
			if (!newNodes[0].id && oldNode.id) newNodes[0].id = oldNode.id;
			this._unregisterId(oldNode);
			this._nodes.splice(index, 1, newNodes[0]);
			if (newNodes[0].id) this._idIndex.set(newNodes[0].id, newNodes[0]);
			return this;
		}
		if (hasInsert) {
			const target = this._resolveNodeIndex(insertAt);
			const position = target.offset < 0 ? target.index : target.index + 1;
			this._nodes.splice(position, 0, ...newNodes);
		} else {
			this._nodes.push(...newNodes);
		}
		for (const node of newNodes) if (node.id) this._registerId(node, node.id);
		return this;
	}
	addSection(section, options = {}) { return this._addContent(section, undefined, options); }
	addSubmessage(submessage, options = {}) {
		const items = this._validateSubmessages(submessage);
		if (!items.length) throw new ContentValidationError('At least one submessage is required');
		return this._addContent(undefined, items, options);
	}
	addText(text, { hyperlink = true, citation = true, latex = true, id, replace, insertAt } = {}) {
		if (typeof text !== 'string') throw new TypeError('Text must be a string');
		const parsed = extractIE(text, { hyperlink, citation, latex });
		const section = AIRich.newLayout('Single', { text: parsed.text, ...(parsed.inline_entities.length ? { inline_entities: parsed.inline_entities } : {}), __typename: 'GenAIMarkdownTextUXPrimitive' });
		return this._addContent(section, { messageType: 2, messageText: text }, { id, replace, insertAt });
	}
	addFOAText(text, options = {}) {
		if (typeof text !== 'string') throw new TypeError('Text must be a string');
		return this._addContent(AIRich.newLayout('Single', { text, __typename: 'FOATextPrimitive' }), { messageType: 2, messageText: text }, options);
	}
	addCode(language, code, options = {}) {
		if (typeof language !== 'string' || typeof code !== 'string') throw new TypeError('Language and code must be strings');
		const meta = AIRich.tokenizer(code, language);
		return this._addContent(AIRich.newLayout('Single', { language, code_blocks: meta.unified_codeBlock, __typename: 'GenAICodeUXPrimitive' }), { messageType: 5, codeMetadata: { codeLanguage: language, codeBlocks: meta.codeBlock } }, options);
	}
	addTable(table, { hyperlink = true, citation = true, latex = true, ...options } = {}) {
		const meta = AIRich.toTableMetadata(table, { hyperlink, citation, latex });
		return this._addContent(AIRich.newLayout('Single', { rows: meta.unified_rows, __typename: 'GenATableUXPrimitive' }), { messageType: 4, tableMetadata: { title: meta.title, rows: meta.rows } }, options);
	}
	addSource(sources = [], options = {}) {
		if (!Array.isArray(sources)) throw new TypeError('Sources must be an array');
		const groups = sources.every(item => typeof item === 'string') ? [sources] : sources;
		if (!groups.every(group => Array.isArray(group) || (group && typeof group === 'object'))) throw new TypeError('Sources must be strings, arrays, or objects');
		const normalized = groups.map(source => {
			if (Array.isArray(source)) {
				const [icon = '', url = '', title = '', subtitle = ''] = source;
				return { icon, url, title, subtitle };
			}
			if (typeof source === 'string') return { icon: '', url: source, title: source, subtitle: '' };
			return { icon: source.favicon ?? source.icon ?? '', url: source.url ?? '', title: source.title ?? '', subtitle: source.subtitle ?? '' };
		});
		const source = normalized.map(({ icon, url, title, subtitle }) => ({
			source_type: 'THIRD_PARTY', source_display_name: title, source_subtitle: subtitle, source_url: url,
			favicon: { url: Toolkit.resolveMedia(this.#client, icon, 'image'), mime_type: 'image/jpeg', width: 16, height: 16 },
		}));
		return this._addContent(AIRich.newLayout('Single', { sources: source, __typename: 'GenAISearchResultPrimitive' }), this.createAlert('GenAISearchResultPrimitive'), options);
	}
	addReels(items, options = {}) {
		if (!(items && typeof items === 'object')) throw new TypeError('Reels items must be an object or array');
		const reels = (Array.isArray(items) ? items : [items]).map(item => ({
			reels_url: item.videoUrl ?? item.url ?? '',
			thumbnail_url: Toolkit.resolveMedia(this.#client, item.thumbnailUrl ?? item.thumbnail ?? '', 'image'),
			creator: item.username ?? item.title ?? '',
			avatar_url: Toolkit.resolveMedia(this.#client, item.profileIconUrl ?? item.profile_url ?? item.profile ?? '', 'image'),
			reels_title: item.reels_title ?? item.title ?? '',
			likes_count: item.likes_count ?? item.like ?? 0,
			shares_count: item.shares_count ?? item.share ?? 0,
			view_count: item.view_count ?? item.view ?? 0,
			reel_source: item.reel_source ?? item.source ?? 'IG',
			is_verified: !!(item.is_verified || item.verified),
			__typename: 'GenAIReelPrimitive',
		}));
		const submessage = { messageType: 9, contentItemsMetadata: { contentType: 1, itemsMetadata: reels.map(item => ({ reelItem: { title: item.creator, profileIconUrl: item.avatar_url, thumbnailUrl: item.thumbnail_url, videoUrl: item.reels_url } })) } };
		return this._addContent(AIRich.newLayout('HScroll', reels), submessage, options);
	}
	addImage(imageUrl, { width, height, status = 'READY', update_text, resolveUrl = false, fetchTimeoutMs, fetchMaxBytes, allowPrivateHosts, id, replace, insertAt } = {}) {
		if (!(typeof imageUrl === 'string' || Buffer.isBuffer(imageUrl) || (Array.isArray(imageUrl) && imageUrl.every(value => typeof value === 'string' || Buffer.isBuffer(value))))) throw new TypeError('imageUrl must be a string, buffer, or an array of strings/buffers');
		const urls = (Array.isArray(imageUrl) ? imageUrl : [imageUrl]).map(item => Toolkit.resolveMedia(this.#client, item, 'image', { resolveUrl, fetchTimeoutMs, fetchMaxBytes, allowPrivateHosts }));
		const sections = urls.map(url => AIRich.newLayout('Single', { media: { url, mime_type: 'image/png', width, height }, imagine_type: 'IMAGE', status: { status, update_text }, __typename: 'GenAIImaginePrimitive' }));
		const submessage = { messageType: 1, gridImageMetadata: { gridImageUrl: { imagePreviewUrl: urls[0] }, imageUrls: urls.map(url => ({ imagePreviewUrl: url, imageHighResUrl: url, sourceUrl: url })) } };
		if (id && sections.length !== 1) throw new Error('Cannot assign one id to multiple image sections');
		return this._addContent(sections, submessage, { id, replace, insertAt });
	}
	addVideo(videoUrl, { autoFill = true, status = 'READY', estimatedTime, id, replace, insertAt } = {}) {
		const items = Array.isArray(videoUrl) ? videoUrl : [videoUrl];
		if (!items.length || items.some(item => !(typeof item === 'string' || Buffer.isBuffer(item) || (item && typeof item === 'object' && item.url)))) throw new TypeError('videoUrl must be a string, buffer, object, or array of those');
		const sections = [];
		for (const item of items) {
			const object = item && typeof item === 'object' && !Buffer.isBuffer(item);
			const url = Toolkit.resolveMedia(this.#client, object ? item.url : item, 'video');
			const bufferPromise = autoFill ? Promise.resolve(url).then(value => Toolkit.fetchBuffer(value)) : null;
			const file_length = object && item.file_length != null ? item.file_length : autoFill ? bufferPromise.then(buffer => buffer.length) : 0;
			const duration = object && item.duration != null ? item.duration : autoFill ? bufferPromise.then(buffer => Toolkit.getMp4Duration(buffer)) : 0;
			const thumbnail = object && item.thumbnail ? Toolkit.resolveMedia(this.#client, item.thumbnail, 'image', { result: 'base64', resize: true })
				: autoFill ? bufferPromise.then(buffer => Toolkit.getMp4Preview(buffer, { time: 0, result: 'base64' })) : null;
			sections.push(AIRich.newLayout('Single', {
				media: { url, mime_type: object ? item.mime_type ?? 'video/mp4' : 'video/mp4', file_length, duration },
				imagine_type: 'ANIMATE',
				status: { status, estimated_completion_time: estimatedTime != null ? Math.floor((Date.now() + estimatedTime) / 1000) : undefined },
				thumbnail: { raw_media: thumbnail },
				__typename: 'GenAIImaginePrimitive',
			}));
		}
		return this._addContent(sections, this.createAlert('GenAIImaginePrimitive (ANIMATE)'), { id, replace, insertAt });
	}
	addProduct(data = {}, options = {}) {
		const items = Array.isArray(data) ? data : [data];
		if (items.some(item => !item || typeof item !== 'object' || Array.isArray(item))) throw new TypeError('Product items must be objects');
		const products = items.map(item => ({
			title: item.title, brand: item.brand, price: item.price, sale_price: item.sale_price,
			product_url: item.product_url ?? item.url,
			image: { url: Toolkit.resolveMedia(this.#client, item.image_url ?? item.image, 'image') },
			additional_images: [{ url: Toolkit.resolveMedia(this.#client, item.icon_url ?? item.icon, 'image') }],
			__typename: 'GenAIProductItemCardPrimitive',
		}));
		return this._addContent(AIRich.newLayout(Array.isArray(data) ? 'HScroll' : 'Single', Array.isArray(data) ? products : products[0]), this.createAlert('GenAIProductItemCardPrimitive'), options);
	}
	addPost(data = {}, options = {}) {
		const posts = Array.isArray(data) ? data : [data];
		if (posts.some(item => !item || typeof item !== 'object' || Array.isArray(item))) throw new TypeError('Post items must be objects');
		const primitives = posts.map(item => ({
			title: item.title ?? '', subtitle: item.subtitle ?? '', username: item.username ?? '',
			profile_picture_url: Toolkit.resolveMedia(this.#client, item.profile_picture_url ?? item.profile_url ?? item.profile ?? '', 'image'),
			is_verified: !!(item.is_verified || item.verified),
			thumbnail_url: Toolkit.resolveMedia(this.#client, item.thumbnail_url ?? item.thumbnail ?? '', 'image'),
			post_caption: item.post_caption ?? item.caption ?? '',
			likes_count: item.likes_count ?? item.like ?? 0,
			comments_count: item.comments_count ?? item.comment ?? 0,
			shares_count: item.shares_count ?? item.share ?? 0,
			post_url: item.post_url ?? item.url ?? '', post_deeplink: item.post_deeplink ?? item.deeplink ?? '',
			source_app: item.source_app || item.source || 'INSTAGRAM', footer_label: item.footer_label ?? item.footer ?? '',
			footer_icon: Toolkit.resolveMedia(this.#client, item.footer_icon ?? item.icon ?? '', 'image'),
			is_carousel: posts.length > 1, orientation: item.orientation ?? 'LANDSCAPE',
			post_type: item.post_type ?? 'VIDEO', __typename: 'GenAIPostPrimitive',
		}));
		return this._addContent(AIRich.newLayout('HScroll', primitives), this.createAlert('GenAIPostPrimitive'), options);
	}
	addMetadata(text, options = {}) {
		if (typeof text !== 'string') throw new TypeError('Text must be a string');
		return this._addContent(AIRich.newLayout('Single', { text, __typename: 'GenAIMetadataTextPrimitive' }), { messageType: 2, messageText: text }, options);
	}
	addTip(text, options = {}) {
		if (typeof text !== 'string') throw new TypeError('Text must be a string');
		return this._addContent(AIRich.newLayout('Single', { text: `ⓘ ${text}`, __typename: 'GenAIMetadataTextPrimitive' }), { messageType: 2, messageText: text }, options);
	}
	addWidget(data, { layout, ...options } = {}) {
		const items = Array.isArray(data) ? data : [data];
		if (items.some(item => !item || typeof item !== 'object' || Array.isArray(item))) throw new TypeError('Widget must be an object or array of objects');
		const widgets = items.map(item => ({
			__typename: 'GenAI3PExtWidgetPrimitive',
			header: { __typename: 'GenAI3PExtWidgetStandardHeader', title: item.title ?? '', ...(item.header ?? {}) },
			body: {
				__typename: 'GenAI3PExtCalendarEventList',
				sections: item.sections ?? [],
				ctas: (item.actions ?? []).map(action => ({
					__typename: 'GenAI3PExtWidgetCTA',
					label: action.label ?? '', state: action.state ?? 'PENDING', kind: action.kind ?? 'OTHER',
					tool_call_id: action.tool_call_id ?? action.id ?? '',
					...(action.toast ? { toast: { __typename: 'GenAI3PExtWidgetToast', label: action.toast.label ?? action.label ?? '' } } : {}),
				})),
				...(item.body ?? {}),
			},
		}));
		return this._addContent(AIRich.newLayout(layout ?? (Array.isArray(data) ? 'HScroll' : 'Single'), Array.isArray(data) ? widgets : widgets[0]), this.createAlert('GenAI3PExtWidgetStandardHeader'), options);
	}
	addFooterAction(data, { layout, ...options } = {}) {
		const items = Array.isArray(data) ? data : [data];
		if (items.some(item => !item || typeof item !== 'object' || Array.isArray(item))) throw new TypeError('Footer action must be an object or array of objects');
		const actions = items.map(item => ({ __typename: 'GenAIFooterActionPrimitive', cta_text: item.text ?? item.cta_text ?? '', cta_type: item.type ?? item.cta_type ?? 'OPEN_URL', cta_url: item.url ?? item.cta_url ?? '' }));
		return this._addContent(AIRich.newLayout(layout ?? (Array.isArray(data) ? 'HScroll' : 'Single'), Array.isArray(data) ? actions : actions[0]), this.createAlert('GenAIFooterActionPrimitive'), options);
	}
	addSuggest(suggestion, { scroll = true, layout, ...options } = {}) {
		const items = Array.isArray(suggestion) ? suggestion : [suggestion];
		if (items.some(item => typeof item !== 'string')) throw new TypeError('Suggestion must be a string or array of strings');
		const suggestions = items.map(text => ({ prompt_text: text, prompt_type: 'SUGGESTED_PROMPT', __typename: 'GenAIFollowUpSuggestionPillPrimitive' }));
		const type = layout ?? (suggestions.length === 1 ? 'Single' : scroll ? 'HScroll' : 'ActionRow');
		return this._addContent(AIRich.newLayout(type, type === 'Single' ? suggestions[0] : suggestions, { __typename: 'GenAIUnifiedResponseSection' }), this.createAlert('GenAIFollowUpSuggestionPillPrimitive'), options);
	}
	/**
	 * Tappable buttons for AI rich responses.
	 * The rich-response protocol has no id-carrying button primitive, so each
	 * button is rendered as a follow-up suggestion pill: tapping it sends the
	 * button text back as a normal message. The builder keeps a text -> id map
	 * so the reply can be resolved with `resolveButton(message)`. The map lives
	 * only in this builder instance's memory: after a process restart (or with
	 * a fresh builder) old replies can no longer be resolved, so persist the
	 * text -> id pairs yourself if you need that.
	 */
	addButton(button, { scroll = true, layout, ...options } = {}) {
		const items = Array.isArray(button) ? button : [button];
		if (!items.length) throw new ContentValidationError('At least one button is required');
		const batchTexts = new Set();
		for (const [index, item] of items.entries()) {
			if (!item || typeof item !== 'object' || Array.isArray(item)) throw new ContentValidationError(`Button [${index}] must be an object with id and text`);
			if (typeof item.text !== 'string' || !item.text.trim()) throw new ContentValidationError(`Button [${index}].text must be a non-empty string`);
			if (typeof item.id !== 'string' || !item.id.trim()) throw new ContentValidationError(`Button [${index}].id must be a non-empty string`);
			if (batchTexts.has(item.text)) throw new DuplicateIdError(item.text);
			batchTexts.add(item.text);
			const existing = this._buttonMap.get(item.text);
			if (existing !== undefined && existing !== item.id) throw new DuplicateIdError(item.text);
		}
		for (const item of items) this._buttonMap.set(item.text, item.id);
		return this.addSuggest(items.map(item => item.text), { scroll, layout, ...options });
	}
	/** Map a reply (string, proto.Message or WAMessage) back to the id given in addButton. */
	resolveButton(reply) {
		const message = reply?.message ?? reply;
		const text = typeof reply === 'string' ? reply
			: message?.conversation ?? message?.extendedTextMessage?.text ?? message?.ephemeralMessage?.message?.extendedTextMessage?.text ?? message?.ephemeralMessage?.message?.conversation;
		if (typeof text !== 'string') return undefined;
		return this._buttonMap.get(text) ?? this._buttonMap.get(text.trim());
	}
	get buttons() { return [...this._buttonMap].map(([text, id]) => ({ id, text })); }
	async build(jid, { bypassDownload = true, forwarded = true, notification = false, includesUnifiedResponse = true, includesSubmessages = true, quoted, quotedParticipant, messageId, ...options } = {}) {
		const forward = forwarded ? { forwardingScore: 1, isForwarded: true, forwardedAiBotMessageInfo: { botJid: '867051314767696@bot' }, forwardOrigin: 4 } : {};
		const notif = notification ? { sessionTransparencyMetadata: { disclaimerText: '~ Ahmad tumbuh kembang', hcaId: `hca_${Date.now()}`, sessionTransparencyType: 1 } } : {};
		const quote = quoted ? {
			stanzaId: quoted?.key?.id || quoted?.id,
			participant: quotedParticipant || quoted?.key?.participant || quoted?.participant || quoted?.key?.remoteJid,
			quotedType: 0,
			quotedMessage: typeof quoted === 'object' && quoted !== null ? (quoted.message ?? quoted) : undefined,
		} : {};
		const sections = this._footer
			? [...await waitAllPromises(this._sections), AIRich.newLayout('Single', { text: this._footer, __typename: 'GenAIMetadataTextPrimitive' })]
			: await waitAllPromises(this._sections);
		if (this._dynamic) {
			this.refreshResponseId();
			this.refreshBotResponseId();
		}
		return generateWAMessageFromContent(jid, {
			messageContextInfo: {
				deviceListMetadata: {},
				deviceListMetadataVersion: 2,
				botMetadata: { messageDisclaimerText: this._title, ...notif, verificationMetadata: AIRich.generateVerificationMetadata(), botResponseId: this._botResponseId },
			},
			...this._extraPayload,
			botForwardedMessage: {
				message: {
					richResponseMessage: {
						messageType: 1,
						submessages: includesSubmessages ? await waitAllPromises(this._submessages) : [],
						unifiedResponse: { data: includesUnifiedResponse ? Buffer.from(Toolkit.stringifyEscaped({ response_id: this._responseId, sections })).toString('base64') : '' },
						contextInfo: { ...forward, ...quote, ...this._contextInfo },
					},
				},
			},
		}, { messageId: messageId || generateMessageIDV2(), ...options });
	}
	async buildEdit(targetJid, targetId, { msg, messageId, ...options } = {}) {
		if (!msg) msg = (await this.build(targetJid, options)).message;
		return generateWAMessageFromContent(targetJid, {
			botForwardedMessage: { message: { protocolMessage: { key: { remoteJid: targetJid, fromMe: true, id: targetId }, type: 14, editedMessage: msg } } },
		}, { messageId: messageId || generateMessageIDV2(), ...options });
	}
	async sendEdit(jid, id, { msg, messageId, additionalNodes = [], ...options } = {}) {
		jid = jid ?? this._lastMessageKey?.remoteJid;
		id = id ?? this._lastMessageKey?.id;
		if (!jid) throw new Error('JID is required');
		if (!id) throw new Error('Message id is required');
		const edited = await this.buildEdit(jid, id, { msg, messageId: messageId || generateMessageIDV2(), ...options });
		await this.#client.relayMessage(jid, edited.message, { messageId: edited.key.id, additionalNodes });
		return edited;
	}
	async send(jid, { bypassDownload = true, forwarded = true, notification = false, includesUnifiedResponse = true, includesSubmessages = true, messageId, additionalNodes = [], ...options } = {}) {
		const msg = await this.build(jid, { forwarded, notification, includesUnifiedResponse, includesSubmessages, messageId, ...options });
		await this.#client.relayMessage(msg.key.remoteJid, msg.message, { messageId: msg.key.id, additionalNodes, ...options });
		if (includesUnifiedResponse && bypassDownload) await this.sendEdit(jid, msg.key.id, { msg: msg.message });
		this._lastMessageKey = msg.key;
		return msg;
	}
	get _sections() { return this._nodes.filter(node => node.section !== null).map(node => node.section); }
	get _submessages() { return this._nodes.filter(node => node.submessage !== null).map(node => node.submessage); }
	get sections() { return this._sections; }
	get items() {
		return this._sections.flatMap(section => Array.isArray(section?.view_model?.primitives) ? section.view_model.primitives : section?.view_model?.primitive ? [section.view_model.primitive] : []);
	}
}

module.exports = { VERSION, Button, ButtonV2, Carousel, AIRich, Toolkit };
