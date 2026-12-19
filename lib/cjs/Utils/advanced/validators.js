'use strict';
/**
 * Parameter validation helpers for the advanced message layer.
 * Every validator throws an AdvancedMessageError with a stable `code`
 * and a `path` pointing at the offending field, so callers can surface
 * precise errors to bot users.
 */
Object.defineProperty(exports, '__esModule', { value: true });

class AdvancedMessageError extends TypeError {
	constructor(message, { code = 'INVALID_ARGUMENT', path } = {}) {
		super(path ? `${path}: ${message}` : message);
		this.name = 'AdvancedMessageError';
		this.code = code;
		if (path) this.path = path;
	}
}

const isPlainObject = value => !!value && typeof value === 'object' && !Array.isArray(value) && !Buffer.isBuffer(value) && !(value instanceof Uint8Array);

const requireObject = (value, path) => {
	if (!isPlainObject(value)) throw new AdvancedMessageError('must be a plain object', { path });
	return value;
};

const requireString = (value, path, { allowEmpty = false, max } = {}) => {
	if (typeof value !== 'string') throw new AdvancedMessageError('must be a string', { path });
	if (!allowEmpty && !value.trim()) throw new AdvancedMessageError('must not be empty', { path });
	if (max !== undefined && value.length > max) throw new AdvancedMessageError(`must be at most ${max} characters`, { path, code: 'TOO_LONG' });
	return value;
};

const optionalString = (value, path, opts) => (value === undefined || value === null ? undefined : requireString(value, path, { allowEmpty: true, ...opts }));

const requireArray = (value, path, { min = 0, max } = {}) => {
	if (!Array.isArray(value)) throw new AdvancedMessageError('must be an array', { path });
	if (value.length < min) throw new AdvancedMessageError(`must contain at least ${min} item(s)`, { path, code: 'TOO_FEW' });
	if (max !== undefined && value.length > max) throw new AdvancedMessageError(`must contain at most ${max} item(s)`, { path, code: 'TOO_MANY' });
	return value;
};

const requireUrl = (value, path, { protocols = ['http:', 'https:'] } = {}) => {
	requireString(value, path);
	let parsed;
	try {
		parsed = new URL(value);
	} catch {
		throw new AdvancedMessageError('must be a valid URL', { path, code: 'INVALID_URL' });
	}
	if (!protocols.includes(parsed.protocol)) throw new AdvancedMessageError(`URL protocol must be one of ${protocols.join(', ')}`, { path, code: 'INVALID_URL' });
	return value;
};

const requirePhone = (value, path) => {
	requireString(value, path);
	const digits = value.replace(/[\s()-]/g, '');
	if (!/^\+?\d{5,16}$/.test(digits)) throw new AdvancedMessageError('must be a phone number (digits, optional leading +)', { path, code: 'INVALID_PHONE' });
	return digits;
};

/** Media source accepted by prepareWAMessageMedia: Buffer, Uint8Array, { url }, { stream } or URL string */
const isMediaSource = value => Buffer.isBuffer(value)
	|| value instanceof Uint8Array
	|| (typeof value === 'string' && /^(https?:\/\/|\.{0,2}\/)/i.test(value))
	|| (isPlainObject(value) && (typeof value.url === 'string' || value.url instanceof URL || typeof value.stream?.pipe === 'function'));

const normalizeMediaSource = (value, path) => {
	if (!isMediaSource(value)) throw new AdvancedMessageError('must be a Buffer, Uint8Array, URL string, { url } or { stream }', { path, code: 'INVALID_MEDIA' });
	return typeof value === 'string' ? { url: value } : value;
};

const requireMessageKey = (key, path = 'key') => {
	requireObject(key, path);
	requireString(key.id, `${path}.id`);
	requireString(key.remoteJid, `${path}.remoteJid`);
	return key;
};

module.exports = {
	AdvancedMessageError,
	isPlainObject,
	requireObject,
	requireString,
	optionalString,
	requireArray,
	requireUrl,
	requirePhone,
	isMediaSource,
	normalizeMediaSource,
	requireMessageKey,
};
