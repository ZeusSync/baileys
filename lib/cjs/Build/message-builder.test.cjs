'use strict';

const assert = require('node:assert/strict');
const Module = require('node:module');
const test = require('node:test');

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
	if (parent?.filename.endsWith('/lib/cjs/Utils/message-builder.js')) {
		if (request === './messages') {
			return {
				generateWAMessageFromContent: (jid, message, options = {}) => ({
					key: { remoteJid: jid, id: options.messageId },
					message,
				}),
				prepareWAMessageMedia: async media => media,
			};
		}
		if (request === './generics') return { generateMessageIDV2: () => 'test-message-id' };
	}
	return originalLoad.call(this, request, parent, isMain);
};

const { AIRich, Button, ButtonV2, Carousel, Toolkit } = require('../Utils/message-builder.js');
const { generateRichMessage } = require('../Utils/rich-messages.js');
const { proto } = require('../../WAProto/index.cjs');
Module._load = originalLoad;

const mainPath = require.resolve('../index.js');
const mainLoad = Module._load;
Module._load = function (request, parent, isMain) {
	if (parent?.filename === mainPath) {
		if (request === './Socket/index') return { __esModule: true, default: () => {} };
		if (request === './Utils/index') return { AIRich, Button, ButtonV2, Carousel, Toolkit };
		return {};
	}
	return mainLoad.call(this, request, parent, isMain);
};
const mainExports = require(mainPath);
Module._load = mainLoad;

const socket = { waUploadToServer: async () => ({}), relayMessage: async () => {} };

test('builders are re-exported from the Baileys package entry point', () => {
	assert.equal(mainExports.Button, Button);
	assert.equal(mainExports.ButtonV2, ButtonV2);
	assert.equal(mainExports.Carousel, Carousel);
	assert.equal(mainExports.AIRich, AIRich);
	assert.equal(mainExports.Toolkit, Toolkit);
});

test('Button builds native-flow selection and reply payloads', async () => {
	const builder = new Button(socket)
		.setTitle('Menu')
		.setBody('Choose')
		.addSelection('Options')
		.makeSection('First')
		.makeRow('', 'One', 'First option', 'one')
		.addReply('Continue', 'continue');

	const result = await builder.build('123@s.whatsapp.net');
	const buttons = result.message.interactiveMessage.nativeFlowMessage.buttons;
	assert.equal(buttons[0].name, 'single_select');
	assert.deepEqual(JSON.parse(buttons[0].buttonParamsJson).sections[0].rows[0], {
		header: '',
		title: 'One',
		description: 'First option',
		id: 'one',
	});
	assert.equal(buttons[1].name, 'quick_reply');
});

test('ButtonV2 and Carousel build their WAProto message shapes', async () => {
	const button = await new ButtonV2(socket).setBody('Legacy').addButton('Open', 'open').build('123@s.whatsapp.net');
	assert.equal(button.message.buttonsMessage.buttons[0].buttonId, 'open');

	const carousel = new Carousel(socket)
		.setBody('Cards')
		.addCard({ header: { hasMediaAttachment: true, imageMessage: {} }, body: { text: 'Card one' } });
	const result = carousel.build('123@s.whatsapp.net');
	assert.equal(result.message.interactiveMessage.carouselMessage.cards.length, 1);
});

test('AIRich supports paired content, standalone submessages, IDs, and serialization', async () => {
	const rich = new AIRich(socket, { dynamic: false })
		.addText('See [docs](https://example.com)', { id: 'text' })
		.addSubmessage({ messageType: 8, messageText: 'extra' });

	assert.equal(rich.hasId('text'), true);
	rich.assignId(1, 'extra');
	assert.throws(() => rich.assignId(1, 'duplicate'), /already has id/);
	rich.delete('extra');
	const result = await rich.build('123@s.whatsapp.net');
	const payload = result.message.botForwardedMessage.message.richResponseMessage;
	assert.equal(payload.submessages.length, 1);
	assert.equal(payload.unifiedResponse.data.length > 0, true);
});

test('Toolkit extracts inline links and resolves nested promises', async () => {
	const parsed = Toolkit.extractIE('Read [docs](https://example.com)');
	assert.equal(parsed.ie[0].type, 'hyperlink');
	assert.equal(parsed.inline_entities[0].metadata.url, 'https://example.com');
	assert.deepEqual(await Toolkit.waitAllPromises({ value: Promise.resolve([Promise.resolve(3)]) }), { value: [3] });
	assert.equal(Toolkit.getMp4Duration(Buffer.alloc(4)), 0);
	assert.ok(AIRich.tokenizer('repeat(); repeat();').codeBlock.some(token => token.codeContent === 'repeat' && token.highlightType === 2));
});

test('AIRich resolves media fields and creates structured table content', async () => {
	// external URLs pass through by default; re-hosting on the WhatsApp CDN is
	// opt-in (resolveUrl: true) because downloading arbitrary URLs is an SSRF
	// surface. A public IP literal keeps the stubbed fetch free of DNS lookups.
	const originalFetch = globalThis.fetch;
	const originalToUrl = Toolkit.toUrl;
	const fetched = [];
	globalThis.fetch = async url => { fetched.push(String(url)); return new Response(Buffer.from('media')); };
	Toolkit.toUrl = async (_client, buffer, type) => `https://mmg.whatsapp.net/${type}/${buffer.length}`;
	try {
	const rich = new AIRich(socket, { dynamic: false })
		.addImage('https://93.184.216.34/image.png', { width: 120, height: 80, resolveUrl: true })
		.addVideo('https://example.com/video.mp4', { autoFill: false })
		.addProduct({ title: 'Product', image: 'https://example.com/product.png' })
		.addTable([['Name'], ['Ada']]);
	const result = await rich.build('123@s.whatsapp.net');
	const payload = result.message.botForwardedMessage.message.richResponseMessage;
	const sections = JSON.parse(Buffer.from(payload.unifiedResponse.data, 'base64').toString()).sections;
	assert.equal(sections.length, 4);
	assert.equal(sections[0].view_model.primitive.media.url, 'https://mmg.whatsapp.net/image/5');
	assert.equal(sections[1].view_model.primitive.media.url, 'https://example.com/video.mp4');
	assert.equal(sections[2].view_model.primitive.image.url, 'https://example.com/product.png');
	assert.deepEqual(fetched, ['https://93.184.216.34/image.png']);
	assert.equal(sections[3].view_model.primitive.rows.length, 2);
	// table cells must be plain strings in both the unified response and the proto submessage
	assert.deepEqual(sections[3].view_model.primitive.rows[1].cells, ['Ada']);
	const table = payload.submessages.find(item => item.tableMetadata).tableMetadata;
	assert.deepEqual(table.rows.map(row => row.items), [['Name'], ['Ada']]);
	const encoded = proto.Message.decode(proto.Message.encode(result.message).finish());
	assert.deepEqual(encoded.botForwardedMessage.message.richResponseMessage.submessages.find(item => item.tableMetadata).tableMetadata.rows[1].items, ['Ada']);
	// WhatsApp-hosted URLs pass through, and resolveUrl: false keeps the old pass-through behaviour
	assert.equal(await Toolkit.resolveMedia(socket, 'https://mmg.whatsapp.net/o/1', 'image'), 'https://mmg.whatsapp.net/o/1');
	assert.equal(await Toolkit.resolveMedia(socket, 'https://example.com/a.png', 'image', { resolveUrl: false }), 'https://example.com/a.png');
	} finally {
		globalThis.fetch = originalFetch;
		Toolkit.toUrl = originalToUrl;
	}
});

test('rich-message serialization keeps footer actions and plain footer text', async () => {
	const result = await generateRichMessage({
		footerAction: { cta_text: 'Open', cta_url: 'https://example.com' },
		footer: 'Regular footer',
	});
	const payload = result.botForwardedMessage.message.richResponseMessage;
	const sections = JSON.parse(Buffer.from(payload.unifiedResponse.data, 'base64').toString()).sections;
	assert.ok(sections.some(section => section.view_model?.primitives?.some(primitive => primitive.__typename === 'GenAIFooterActionPrimitive')));
	assert.ok(sections.some(section => section.view_model?.primitive?.text === 'Regular footer'));
});

test('Toolkit media fetching is opt-in and guarded against private hosts, redirects, size and timeouts', async () => {
	const originalFetch = globalThis.fetch;
	const originalToUrl = Toolkit.toUrl;
	let fetches = 0;
	globalThis.fetch = async () => { fetches++; return new Response(Buffer.from('media')); };
	Toolkit.toUrl = async (_client, buffer, type) => `https://mmg.whatsapp.net/${type}/${buffer.length}`;
	try {
		// default: external URL passes through, nothing is downloaded
		assert.equal(await Toolkit.resolveMedia(socket, 'https://example.com/a.png', 'image'), 'https://example.com/a.png');
		assert.equal(fetches, 0);
		// opt-in re-hosts
		assert.equal(await Toolkit.resolveMedia(socket, 'https://93.184.216.34/a.png', 'image', { resolveUrl: true }), 'https://mmg.whatsapp.net/image/5');
		assert.equal(fetches, 1);
		// private / internal targets are refused before any fetch, errors explicit
		for (const url of ['https://127.0.0.1/x', 'https://10.0.0.1/x', 'https://192.168.1.1/x', 'https://169.254.169.254/latest/meta-data', 'https://[::1]/x', 'https://localhost/x']) {
			await assert.rejects(Toolkit.resolveMedia(socket, url, 'image', { resolveUrl: true }), err => err.code === 'FETCH_PRIVATE_HOST', url);
		}
		assert.equal(fetches, 1);
		// redirect into a private host is refused on the second hop
		globalThis.fetch = async () => new Response(null, { status: 302, headers: { location: 'https://127.0.0.1/secret' } });
		await assert.rejects(Toolkit.fetchBuffer('https://93.184.216.34/a', {}, { silent: false }), err => err.code === 'FETCH_PRIVATE_HOST');
		// size cap while streaming
		globalThis.fetch = async () => new Response(Buffer.alloc(2048));
		await assert.rejects(Toolkit.fetchBuffer('https://93.184.216.34/a', {}, { silent: false, maxBytes: 1024 }), err => err.code === 'FETCH_TOO_LARGE');
		// timeout
		globalThis.fetch = (_url, options) => new Promise((_resolve, reject) => {
			options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
		});
		await assert.rejects(Toolkit.fetchBuffer('https://93.184.216.34/a', {}, { silent: false, timeoutMs: 10 }), err => err.code === 'FETCH_TIMEOUT');
		// legacy silent mode still collapses failures to an empty buffer
		assert.equal((await Toolkit.fetchBuffer('https://127.0.0.1/x')).length, 0);
	} finally {
		globalThis.fetch = originalFetch;
		Toolkit.toUrl = originalToUrl;
	}
});
