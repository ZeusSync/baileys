'use strict';
/**
 * Socket-level conveniences attached by makeWASocket. Everything here is a
 * thin, validated layer over existing primitives (sendMessage, ev) — no new
 * protocol behaviour. Existing socket members are never overwritten.
 */
Object.defineProperty(exports, '__esModule', { value: true });

const v = require('./validators');
const { parseInteractiveResponse } = require('./responses');

const DEFAULT_WAIT_TIMEOUT_MS = 60_000;

const onEvent = (ev, event, handler) => {
	v.requireString(event, 'event');
	if (typeof handler !== 'function') throw new v.AdvancedMessageError('must be a function', { path: 'handler' });
	ev.on(event, handler);
	let active = true;
	return () => {
		if (!active) return;
		active = false;
		ev.off(event, handler);
	};
};

/**
 * Resolve with the first payload of `event` for which `predicate` returns truthy.
 * Rejects on timeout, abort signal, or connection close. All listeners and the
 * timer are always removed, so repeated calls do not leak.
 * `timeoutMs` defaults to 60s; pass 0 or Infinity to wait without a timeout.
 * Negative or NaN values are rejected instead of silently disabling the timer.
 */
const waitForEvent = (ev, event, predicate = () => true, { timeoutMs = DEFAULT_WAIT_TIMEOUT_MS, signal } = {}) => {
	v.requireString(event, 'event');
	if (typeof predicate !== 'function') throw new v.AdvancedMessageError('must be a function', { path: 'predicate' });
	if (typeof timeoutMs !== 'number' || Number.isNaN(timeoutMs) || timeoutMs < 0) {
		throw new v.AdvancedMessageError('must be a non-negative number of milliseconds (0 or Infinity waits without a timeout)', { path: 'timeoutMs' });
	}
	return new Promise((resolve, reject) => {
		let timer;
		const cleanup = () => {
			clearTimeout(timer);
			ev.off(event, listener);
			if (event !== 'connection.update') ev.off('connection.update', closeListener);
			signal?.removeEventListener?.('abort', onAbort);
		};
		const finish = (fn, value) => { cleanup(); fn(value); };
		const listener = async payload => {
			try {
				if (event === 'connection.update') closeListener(payload);
				if (await predicate(payload)) finish(resolve, payload);
			} catch (error) {
				finish(reject, error);
			}
		};
		const closeListener = update => {
			if (update?.connection === 'close' && event !== 'connection.update') {
				const error = update.lastDisconnect?.error || Object.assign(new Error('Connection Closed'), { code: 'CONNECTION_CLOSED' });
				finish(reject, error);
			}
		};
		const onAbort = () => finish(reject, Object.assign(new Error('waitForEvent aborted'), { name: 'AbortError', code: 'ABORTED' }));
		if (signal?.aborted) return onAbort();
		ev.on(event, listener);
		if (event !== 'connection.update') ev.on('connection.update', closeListener);
		signal?.addEventListener?.('abort', onAbort, { once: true });
		if (timeoutMs && Number.isFinite(timeoutMs)) {
			timer = setTimeout(() => finish(reject, Object.assign(new Error(`Timed out waiting for "${event}" after ${timeoutMs}ms`), { code: 'TIMEOUT' })), timeoutMs);
		}
	});
};

const attachedSockets = new WeakSet();

const attachAdvancedSocketApi = sock => {
	// idempotent: a second attach must not add another connection.update
	// listener or split connectionState across two closures
	if (attachedSockets.has(sock)) return sock;
	attachedSockets.add(sock);
	const define = (name, value) => {
		if (!(name in sock)) sock[name] = value;
	};
	const ev = sock.ev;

	let connectionState = 'connecting';
	if (ev?.on) {
		ev.on('connection.update', update => {
			if (update?.connection) connectionState = update.connection;
		});
	}
	if (!('connectionState' in sock)) {
		Object.defineProperty(sock, 'connectionState', { get: () => connectionState, enumerable: true });
	}

	define('react', async (key, emoji, options = {}) => {
		v.requireMessageKey(key);
		if (typeof emoji !== 'string') throw new v.AdvancedMessageError('must be a string (use "" to remove)', { path: 'emoji' });
		return sock.sendMessage(key.remoteJid, { react: { key, text: emoji } }, options);
	});
	define('unreact', (key, options = {}) => sock.react(key, '', options));
	define('editMessage', async (key, content, options = {}) => {
		v.requireMessageKey(key);
		if (key.fromMe === false) throw new v.AdvancedMessageError('only your own messages can be edited', { path: 'key.fromMe', code: 'NOT_FROM_ME' });
		const next = typeof content === 'string' ? { text: content } : { ...v.requireObject(content, 'content') };
		if (next.edit) throw new v.AdvancedMessageError('do not pass edit; the key argument is used', { path: 'content.edit' });
		return sock.sendMessage(key.remoteJid, { ...next, edit: key }, options);
	});
	define('sendInteractive', (jid, spec, options = {}) => sock.sendMessage(jid, { interactive: spec }, options));
	define('sendCarousel', (jid, spec, options = {}) => sock.sendMessage(jid, { carousel: spec }, options));
	define('onEvent', (event, handler) => onEvent(ev, event, handler));
	define('waitForEvent', (event, predicate, options) => waitForEvent(ev, event, predicate, options));
	define('waitForOpen', async (timeoutMs = DEFAULT_WAIT_TIMEOUT_MS) => {
		if (connectionState === 'open') return;
		await waitForEvent(ev, 'connection.update', update => {
			if (update.connection === 'close') throw update.lastDisconnect?.error || Object.assign(new Error('Connection Closed'), { code: 'CONNECTION_CLOSED' });
			return update.connection === 'open';
		}, { timeoutMs });
	});
	define('onButtonResponse', handler => {
		if (typeof handler !== 'function') throw new v.AdvancedMessageError('must be a function', { path: 'handler' });
		return onEvent(ev, 'messages.upsert', async ({ messages = [], type }) => {
			for (const message of messages) {
				const response = parseInteractiveResponse(message);
				if (!response) continue;
				try {
					await handler(response, message, type);
				} catch (error) {
					sock.logger?.error?.({ err: error }, 'onButtonResponse handler failed');
				}
			}
		});
	});
	return sock;
};

module.exports = { attachAdvancedSocketApi, waitForEvent, onEvent, DEFAULT_WAIT_TIMEOUT_MS };
