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
	// Text has a real submessage, so unifiedResponse is omitted by default
	// (no WhatsApp unverified-media "Unduh" prompt).
	assert.equal(payload.unifiedResponse.data, '');
});

test('AIRich default text+code has no unifiedResponse and no bypass edit; explicit and section-only keep it', async () => {
	const relays = [];
	const relaySocket = { waUploadToServer: async () => ({}), relayMessage: async (jid, message) => relays.push(message) };
	const rich = new AIRich(relaySocket, { dynamic: false })
		.addText('Ini orinya: https://github.com/WhiskeySockets/Baileys')
		.addCode('bash', 'npm i @whiskeysockets/baileys');
	const sent = await rich.send('123@s.whatsapp.net');
	const payload = sent.message.botForwardedMessage.message.richResponseMessage;
	assert.equal(payload.unifiedResponse.data, '');
	assert.deepEqual(payload.submessages.map(sub => sub.messageType), [2, 5]);
	assert.equal(relays.length, 1);

	const explicit = await new AIRich(socket, { dynamic: false })
		.addText('Halo')
		.build('123@s.whatsapp.net', { includesUnifiedResponse: true });
	assert.equal(explicit.message.botForwardedMessage.message.richResponseMessage.unifiedResponse.data.length > 0, true);

	const sectionOnly = await new AIRich(socket, { dynamic: false })
		.addProduct({ title: 'Product', image: 'https://example.com/product.png' })
		.build('123@s.whatsapp.net');
	assert.equal(sectionOnly.message.botForwardedMessage.message.richResponseMessage.unifiedResponse.data.length > 0, true);

	const richDefault = await generateRichMessage({ text: 'Halo', code: { language: 'bash', code: 'npm i x' } });
	assert.equal(richDefault.botForwardedMessage.message.richResponseMessage.unifiedResponse.data, '');
	const richSectionOnly = await generateRichMessage({ suggestions: ['Lanjut'] });
	assert.equal(richSectionOnly.botForwardedMessage.message.richResponseMessage.unifiedResponse.data.length > 0, true);
});

test('unified-only AIRich/richMessage content keeps unified by default and falls back to text when forced off', async () => {
	const product = new AIRich(socket, { dynamic: false })
		.addProduct({ title: 'Sepatu', price: 'Rp100.000', url: 'https://example.com/sepatu', image: 'https://example.com/s.png' });
	const byDefault = await product.build('123@s.whatsapp.net');
	assert.equal(byDefault.message.botForwardedMessage.message.richResponseMessage.unifiedResponse.data.length > 0, true);
	const forcedOff = await product.build('123@s.whatsapp.net', { includesUnifiedResponse: false });
	const forcedPayload = forcedOff.message.botForwardedMessage.message.richResponseMessage;
	assert.equal(forcedPayload.unifiedResponse.data, '');
	assert.match(forcedPayload.submessages[0].messageText, /Sepatu/);
	assert.doesNotMatch(forcedPayload.submessages[0].messageText, /UNSUPPORTED_TYPE/);

	const richForcedOff = await generateRichMessage({
		productSingle: { title: 'Tas', price: 'Rp50.000', product_url: 'https://example.com/tas', image: 'https://example.com/t.png' },
		includesUnifiedResponse: false,
	});
	const richPayload = richForcedOff.botForwardedMessage.message.richResponseMessage;
	assert.equal(richPayload.unifiedResponse.data, '');
	assert.match(richPayload.submessages[0].messageText, /Tas/);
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
	const rich = new AIRich(socket, { dynamic: false })
		.addImage('https://example.com/image.png', { width: 120, height: 80 })
		.addVideo('https://example.com/video.mp4', { autoFill: false })
		.addProduct({ title: 'Product', image: 'https://example.com/product.png' })
		.addTable([['Name'], ['Ada']]);
	const result = await rich.build('123@s.whatsapp.net');
	const payload = result.message.botForwardedMessage.message.richResponseMessage;
	const sections = JSON.parse(Buffer.from(payload.unifiedResponse.data, 'base64').toString()).sections;
	assert.equal(sections.length, 4);
	assert.equal(sections[0].view_model.primitive.media.url, 'https://example.com/image.png');
	assert.equal(sections[1].view_model.primitive.media.url, 'https://example.com/video.mp4');
	assert.equal(sections[2].view_model.primitive.image.url, 'https://example.com/product.png');
	assert.equal(sections[3].view_model.primitive.rows.length, 2);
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
