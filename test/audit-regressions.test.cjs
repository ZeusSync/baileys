'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const Module = require('node:module');
const { Readable } = require('node:stream');
const test = require('node:test');

let uploadId = 0;
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
	const filename = parent?.filename || '';
	if (filename.endsWith('/lib/cjs/Utils/messages-media.js')) {
		if (request === '@hapi/boom') return { Boom: class Boom extends Error {} };
		if (request === '../../WAProto/index.cjs') {
			return { proto: { MediaRetryNotification: { ResultType: { SUCCESS: 0, DECRYPTION_ERROR: 1, NOT_FOUND: 2, GENERAL_ERROR: 3 } } } };
		}
		if (request === '../WABinary') return {};
		if (request === '../Defaults') return { MEDIA_HKDF_KEY_MAPPING: { image: 'Image' } };
		if (request === './crypto') return { hkdf: () => Buffer.alloc(112) };
		if (request === './generics') return { generateMessageIDV2: () => `audit-${++uploadId}` };
	}
	if (filename.endsWith('/lib/cjs/Utils/generics.js')) {
		if (request === '@hapi/boom') return { Boom: class Boom extends Error {} };
		if (request === '../../WAProto/index.cjs') {
			return { proto: { WebMessageInfo: { Status: { SERVER_ACK: 1, PLAYED: 2, READ: 3, DELIVERY_ACK: 4 } } } };
		}
		if (request === '../Types') return { DisconnectReason: { connectionReplaced: 409 } };
		if (request === '../WABinary' || request === './crypto') return {};
	}
	return originalLoad.call(this, request, parent, isMain);
};

const media = require('../lib/cjs/Utils/messages-media.js');
const { fetchLatestBaileysVersion } = require('../lib/cjs/Utils/generics.js');
Module._load = originalLoad;

test('remote media exactly at maxContentLength is accepted; larger input is rejected', async () => {
	media.getStream = async () => ({ stream: Readable.from([Buffer.alloc(4), Buffer.alloc(4)]), type: 'remote' });
	const uploaded = await media.encryptedStream({}, 'image', { opts: { maxContentLength: 8 } });
	assert.equal(uploaded.fileLength, 8);
	await fs.unlink(uploaded.encFilePath);

	media.getStream = async () => ({ stream: Readable.from([Buffer.alloc(4), Buffer.alloc(5)]), type: 'remote' });
	await assert.rejects(media.encryptedStream({}, 'image', { opts: { maxContentLength: 8 } }), /content length exceeded/);
});

test('version lookup parses a declaration independent of its line position', async () => {
	const originalFetch = global.fetch;
	global.fetch = async () => ({
		ok: true,
		text: async () => '// header\n\nexport const version = [ 2,\n 3010, 123456 ] as const;\n',
	});
	try {
		const result = await fetchLatestBaileysVersion();
		assert.deepEqual(result, { version: [2, 3010, 123456], isLatest: true });
	} finally {
		global.fetch = originalFetch;
	}
});

test('version lookup preserves fallback behavior when no declaration is found', async () => {
	const originalFetch = global.fetch;
	global.fetch = async () => ({ ok: true, text: async () => 'export const unrelated = [1, 2, 3];' });
	try {
		const result = await fetchLatestBaileysVersion();
		assert.deepEqual(result.version, [2, 3000, 1043857760]);
		assert.equal(result.isLatest, false);
		assert.ok(result.error instanceof Error);
	} finally {
		global.fetch = originalFetch;
	}
});
