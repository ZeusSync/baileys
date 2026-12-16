'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs/promises');
const test = require('node:test');

const B = require('../index.js');
const A = require('../Utils/advanced/index.js');
const { proto } = B;

const JID = '6281234567890@s.whatsapp.net';
const USER = '6280000000000@s.whatsapp.net';

/** encode -> decode through the real WAProto schema; throws if the payload is not valid protobuf */
const roundTrip = message => proto.Message.decode(proto.Message.encode(proto.Message.fromObject(message)).finish());

const generate = (content, extra = {}) => B.generateWAMessage(JID, content, { userJid: USER, upload: async () => { throw new Error('no upload expected'); }, ...extra });

// 1x1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const fakeUpload = async (filePath, { mediaType }) => {
	await fs.access(filePath);
	return { mediaUrl: `https://mmg.whatsapp.net/v/t62/${mediaType}-test`, directPath: `/v/t62/${mediaType}-test` };
};

test('modern builders now reach the wire (raw flag was previously rejected as "Invalid media type")', async () => {
	const msg = await generate(B.prepareModernMessageContent({ question: { text: 'Apa kabar?' } }));
	const decoded = roundTrip(msg.message);
	assert.equal(decoded.questionMessage.message.extendedTextMessage.text, 'Apa kabar?');
	assert.equal(decoded.questionMessage.message.extendedTextMessage.contextInfo.isQuestion, true);
});

test('numeric backgroundColor is kept (assertColor previously returned undefined for numbers)', async () => {
	const msg = await generate({ text: 'status' }, { backgroundColor: 0xff112233 });
	assert.equal(msg.message.extendedTextMessage.backgroundArgb, 0xff112233);
	const hex = await generate({ text: 'status' }, { backgroundColor: '#112233' });
	assert.equal(hex.message.extendedTextMessage.backgroundArgb, 0xff112233);
});

test('interactive spec serializes to a valid native-flow interactiveMessage', async () => {
	const msg = await generate({
		interactive: {
			title: 'Toko', body: 'Pilih paket', footer: 'Zeus',
			buttons: [
				{ id: 'menu', text: 'Buka Menu' },
				{ type: 'url', text: 'Website', url: 'https://example.com' },
				{ type: 'call', text: 'Telepon', phone: '+62 812-3456-7890' },
				{ type: 'copy', text: 'Salin', code: 'PROMO26' },
				{ type: 'list', title: 'Paket', sections: [{ title: 'Data', rows: [{ id: '1gb', title: '1GB', description: 'Rp1.500' }] }] },
				{ name: 'galaxy_message', params: { flow_id: '123' } },
			],
		},
		mentions: ['628111@s.whatsapp.net'],
	});
	const im = roundTrip(msg.message).interactiveMessage;
	assert.equal(im.body.text, 'Pilih paket');
	assert.equal(im.footer.text, 'Zeus');
	assert.equal(im.header.title, 'Toko');
	assert.equal(im.header.hasMediaAttachment, false);
	assert.deepEqual(im.nativeFlowMessage.buttons.map(b => b.name), ['quick_reply', 'cta_url', 'cta_call', 'cta_copy', 'single_select', 'galaxy_message']);
	assert.deepEqual(JSON.parse(im.nativeFlowMessage.buttons[0].buttonParamsJson), { display_text: 'Buka Menu', id: 'menu' });
	assert.equal(JSON.parse(im.nativeFlowMessage.buttons[1].buttonParamsJson).merchant_url, 'https://example.com');
	assert.equal(JSON.parse(im.nativeFlowMessage.buttons[2].buttonParamsJson).phone_number, '+6281234567890');
	assert.equal(JSON.parse(im.nativeFlowMessage.buttons[4].buttonParamsJson).sections[0].rows[0].id, '1gb');
	assert.deepEqual(im.contextInfo.mentionedJid, ['628111@s.whatsapp.net']);
});

test('interactive image header is uploaded through the real prepareWAMessageMedia pipeline', async () => {
	const builder = new A.InteractiveBuilder().setBody('Dengan gambar').setImage(PNG).addReply('OK', 'ok');
	const msg = await generate(builder.toContent(), { upload: fakeUpload });
	const header = roundTrip(msg.message).interactiveMessage.header;
	assert.equal(header.hasMediaAttachment, true);
	assert.equal(header.imageMessage.url, 'https://mmg.whatsapp.net/v/t62/image-test');
	assert.equal(header.imageMessage.mediaKey.length, 32);
	assert.equal(Number(header.imageMessage.fileLength), PNG.length);
});

test('serializer without an uploader refuses raw media instead of sending a broken header', async () => {
	await assert.rejects(A.serializeInteractive({ body: 'x', image: PNG }), err => err.code === 'NO_UPLOADER');
	const prepared = await A.serializeInteractive({ body: 'x', imageMessage: { url: 'https://mmg.whatsapp.net/x', mimetype: 'image/png' } });
	assert.equal(prepared.header.imageMessage.url, 'https://mmg.whatsapp.net/x');
});

test('carousel builds cards and enforces media + card limits', async () => {
	const card = id => new A.InteractiveBuilder().setTitle(`Kartu ${id}`).setBody('Isi').setImage(PNG).addReply('Pilih', `pick-${id}`);
	const carousel = new A.CarouselBuilder().setBody('Katalog').setFooter('Geser').addCard(card(1)).addCard(card(2).toSpec());
	const msg = await generate(carousel.toContent(), { upload: fakeUpload });
	const im = roundTrip(msg.message).interactiveMessage;
	assert.equal(im.carouselMessage.cards.length, 2);
	assert.equal(im.carouselMessage.cards[1].header.title, 'Kartu 2');
	assert.ok(im.carouselMessage.cards[0].header.imageMessage.mediaKey);
	assert.equal(JSON.parse(im.carouselMessage.cards[1].nativeFlowMessage.buttons[0].buttonParamsJson).id, 'pick-2');

	assert.throws(() => new A.CarouselBuilder().addCard({ body: 'tanpa media' }), err => err.code === 'MISSING_MEDIA');
	const full = new A.CarouselBuilder();
	for (let i = 0; i < A.MAX_CAROUSEL_CARDS; i++) full.addCard({ image: PNG });
	assert.throws(() => full.addCard({ image: PNG }), err => err.code === 'TOO_MANY');
	await assert.rejects(A.serializeCarousel({ cards: [] }), err => err.code === 'TOO_FEW');
});

test('button validation reports precise paths and codes', () => {
	const bad = (buttons, code) => assert.throws(() => A.serializeNativeFlowButtons(buttons), err => err instanceof A.AdvancedMessageError && err.code === code);
	bad([{ type: 'url', text: 'x', url: 'javascript:alert(1)' }], 'INVALID_URL');
	bad([{ type: 'call', text: 'x', phone: 'abc' }], 'INVALID_PHONE');
	bad([{ id: 'a', text: 'A' }, { id: 'a', text: 'B' }], 'DUPLICATE_ID');
	bad([{ type: 'list', title: 'L', sections: [{ rows: [{ id: 'r', title: '1' }] }, { rows: [{ id: 'r', title: '2' }] }] }], 'DUPLICATE_ID');
	bad([{ type: 'teleport', text: 'x' }], 'UNKNOWN_BUTTON_TYPE');
	bad([{ name: 'x', params: '{not json' }], 'INVALID_JSON');
	assert.throws(() => A.serializeNativeFlowButtons([{ type: 'reply', text: '', id: 'a' }]), /buttons\[0\]\.text: must not be empty/);
});

test('NativeFlow builder output equals the existing Button builder output for shared button names', () => {
	const flow = new A.NativeFlow().reply('Lanjut', 'next').copy('Salin', 'KODE').serialize();
	assert.deepEqual(flow.buttons.map(b => b.name), ['quick_reply', 'cta_copy']);
	assert.equal(flow.messageVersion, 1);
	const legacy = new B.Button({}).addReply('Lanjut', 'next').addCopy('Salin', 'KODE')._buttons;
	assert.deepEqual(JSON.parse(flow.buttons[0].buttonParamsJson), JSON.parse(legacy[0].buttonParamsJson));
	assert.equal(JSON.parse(flow.buttons[1].buttonParamsJson).copy_code, JSON.parse(legacy[1].buttonParamsJson).copy_code);
});

test('makeContextInfo produces WAProto-valid ContextInfo', async () => {
	const ctx = A.makeContextInfo({
		mentions: ['1@s.whatsapp.net', '1@s.whatsapp.net'],
		forwarded: 5,
		externalAdReply: { title: 'Judul', body: 'Isi', sourceUrl: 'https://example.com', mediaType: 'image', renderLargerThumbnail: true },
		newsletter: { jid: '120363000000000000@newsletter', name: 'Channel', serverMessageId: 100 },
		expiration: 86400,
	});
	assert.deepEqual(ctx.mentionedJid, ['1@s.whatsapp.net']);
	const msg = await generate({ text: 'hai', contextInfo: ctx });
	const decoded = roundTrip(msg.message).extendedTextMessage.contextInfo;
	assert.equal(decoded.forwardingScore, 5);
	assert.equal(decoded.externalAdReply.mediaType, 1);
	assert.equal(decoded.forwardedNewsletterMessageInfo.newsletterJid, '120363000000000000@newsletter');
	assert.equal(decoded.expiration, 86400);
	assert.throws(() => A.makeContextInfo({ newsletter: { jid: '123@g.us' } }), err => err.code === 'INVALID_JID');
});

test('parseInteractiveResponse handles every reply family and unwraps containers', () => {
	const cases = [
		[{ buttonsResponseMessage: { selectedButtonId: 'b1', selectedDisplayText: 'B1' } }, { type: 'buttons', id: 'b1', text: 'B1' }],
		[{ templateButtonReplyMessage: { selectedId: 't1', selectedDisplayText: 'T1', selectedIndex: 2 } }, { type: 'template', id: 't1', text: 'T1', index: 2 }],
		[{ listResponseMessage: { title: 'Row', singleSelectReply: { selectedRowId: 'r1' } } }, { type: 'list', id: 'r1', text: 'Row' }],
		[{ ephemeralMessage: { message: { interactiveResponseMessage: { body: { text: 'Menu' }, nativeFlowResponseMessage: { name: 'quick_reply', paramsJson: '{"id":"menu"}' } } } } }, { type: 'native_flow', id: 'menu', text: 'Menu', name: 'quick_reply' }],
	];
	for (const [message, expected] of cases) {
		const parsed = A.parseInteractiveResponse({ key: {}, message: roundTrip(message) });
		for (const [key, value] of Object.entries(expected)) assert.equal(parsed[key], value, `${expected.type}.${key}`);
	}
	assert.equal(A.parseInteractiveResponse({ message: { conversation: 'hi' } }), null);
	assert.equal(A.parseInteractiveResponse({ message: { interactiveResponseMessage: { nativeFlowResponseMessage: { paramsJson: '{bad' } } } }).id, undefined);
});

const makeFakeSock = () => {
	const ev = new EventEmitter();
	const sent = [];
	const sock = { ev, logger: { error: () => {} }, sendMessage: async (jid, content, options) => { sent.push({ jid, content, options }); return { key: { id: 'X', remoteJid: jid } }; } };
	A.attachAdvancedSocketApi(sock);
	return { sock, ev, sent };
};

test('socket extensions: react / unreact / editMessage / sendInteractive map onto sendMessage', async () => {
	const { sock, sent } = makeFakeSock();
	const key = { id: 'ABC', remoteJid: JID, fromMe: true };
	await sock.react(key, '🔥');
	await sock.unreact(key);
	await sock.editMessage(key, 'teks baru');
	await sock.sendInteractive(JID, { body: 'x', buttons: [{ id: 'a', text: 'A' }] });
	await sock.sendCarousel(JID, { cards: [{ image: PNG }] });
	assert.deepEqual(sent[0].content, { react: { key, text: '🔥' } });
	assert.equal(sent[1].content.react.text, '');
	assert.deepEqual(sent[2].content, { text: 'teks baru', edit: key });
	assert.ok(sent[3].content.interactive);
	assert.ok(sent[4].content.carousel);
	await assert.rejects(sock.editMessage({ ...key, fromMe: false }, 'x'), err => err.code === 'NOT_FROM_ME');
	await assert.rejects(sock.react({ id: 'x' }, '👍'), /key.remoteJid/);
});

test('socket extensions never overwrite existing socket members', () => {
	const ev = new EventEmitter();
	const own = async () => 'own';
	const sock = A.attachAdvancedSocketApi({ ev, sendMessage: async () => {}, react: own });
	assert.equal(sock.react, own);
});

test('waitForEvent resolves with the payload, and always removes its listeners', async () => {
	const { sock, ev } = makeFakeSock();
	const baseline = { up: ev.listenerCount('messages.upsert'), conn: ev.listenerCount('connection.update') };
	const pending = sock.waitForEvent('messages.upsert', p => p.type === 'notify', { timeoutMs: 1000 });
	ev.emit('messages.upsert', { type: 'append' });
	ev.emit('messages.upsert', { type: 'notify', messages: [1] });
	assert.deepEqual(await pending, { type: 'notify', messages: [1] });
	assert.equal(ev.listenerCount('messages.upsert'), baseline.up);
	assert.equal(ev.listenerCount('connection.update'), baseline.conn);

	await assert.rejects(sock.waitForEvent('x', () => false, { timeoutMs: 10 }), err => err.code === 'TIMEOUT');
	const controller = new AbortController();
	const aborted = sock.waitForEvent('x', () => false, { signal: controller.signal, timeoutMs: 0 });
	controller.abort();
	await assert.rejects(aborted, err => err.code === 'ABORTED');
	const closed = sock.waitForEvent('x', () => false, { timeoutMs: 1000 });
	ev.emit('connection.update', { connection: 'close' });
	await assert.rejects(closed, err => err.code === 'CONNECTION_CLOSED');
	assert.equal(ev.listenerCount('x'), 0);
	assert.equal(ev.listenerCount('connection.update'), baseline.conn);
});

test('connectionState / waitForOpen track connection.update', async () => {
	const { sock, ev } = makeFakeSock();
	assert.equal(sock.connectionState, 'connecting');
	const open = sock.waitForOpen(1000);
	ev.emit('connection.update', { connection: 'open' });
	await open;
	assert.equal(sock.connectionState, 'open');
	await sock.waitForOpen(1); // already open -> immediate
	ev.emit('connection.update', { connection: 'close' });
	const failing = sock.waitForOpen(1000);
	ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: new Error('logged out') } });
	await assert.rejects(failing, /logged out/);
});

test('onButtonResponse dispatches parsed replies and can unsubscribe', async () => {
	const { sock, ev } = makeFakeSock();
	const seen = [];
	const off = sock.onButtonResponse(response => { seen.push(response.id); throw new Error('handler errors are contained'); });
	ev.emit('messages.upsert', { type: 'notify', messages: [{ message: { conversation: 'x' } }, { message: { buttonsResponseMessage: { selectedButtonId: 'b1' } } }] });
	await new Promise(resolve => setImmediate(resolve));
	off();
	off();
	ev.emit('messages.upsert', { type: 'notify', messages: [{ message: { buttonsResponseMessage: { selectedButtonId: 'b2' } } }] });
	await new Promise(resolve => setImmediate(resolve));
	assert.deepEqual(seen, ['b1']);
});

test('AIRich.addButton renders suggestion pills and resolves replies back to ids', async () => {
	const relayed = [];
	const ai = new B.AIRich({ waUploadToServer: async () => ({}), relayMessage: async (jid, message, opts) => relayed.push({ jid, message, opts }) });
	ai.addText('Halo, selamat datang!')
		.addImage('https://example.com/image.jpg')
		.addTable([['Paket', 'Harga'], ['1GB', '1500'], ['2GB', '2500']])
		.addButton({ id: 'menu', text: 'Buka Menu' })
		.addButton([{ id: 'help', text: 'Bantuan' }, { id: 'promo', text: 'Promo' }]);
	assert.deepEqual(ai.buttons, [{ id: 'menu', text: 'Buka Menu' }, { id: 'help', text: 'Bantuan' }, { id: 'promo', text: 'Promo' }]);
	assert.equal(ai.resolveButton('Buka Menu'), 'menu');
	assert.equal(ai.resolveButton({ message: { extendedTextMessage: { text: 'Promo' } } }), 'promo');
	assert.equal(ai.resolveButton('lainnya'), undefined);
	assert.throws(() => ai.addButton({ id: 'other', text: 'Buka Menu' }), /already exists/);
	assert.throws(() => ai.addButton({ text: 'tanpa id' }), /id must be a non-empty string/);

	const msg = await ai.send(JID);
	const rich = roundTrip(msg.message).botForwardedMessage.message.richResponseMessage;
	const unified = JSON.parse(Buffer.from(rich.unifiedResponse.data, 'base64').toString('utf8'));
	const pills = unified.sections.flatMap(s => s.view_model.primitives ?? [s.view_model.primitive]).filter(p => p?.__typename === 'GenAIFollowUpSuggestionPillPrimitive');
	assert.deepEqual(pills.map(p => p.prompt_text), ['Buka Menu', 'Bantuan', 'Promo']);
	assert.equal(rich.submessages[2].messageType, 4); // table submessage
	assert.equal(relayed.length, 2); // message + bypass-download edit, as before
});

test('legacy sendMessage content keys are unaffected', async () => {
	const text = await generate({ text: 'halo' });
	assert.equal(text.message.extendedTextMessage.text, 'halo');
	const poll = await generate({ poll: { name: 'P', values: ['a', 'b'], selectableCount: 1 } });
	assert.equal(poll.message.pollCreationMessageV3.options.length, 2);
	const react = await generate({ react: { key: { id: '1', remoteJid: JID }, text: '👍' } });
	assert.equal(react.message.reactionMessage.text, '👍');
	const edit = await generate({ text: 'baru', edit: { id: '1', remoteJid: JID, fromMe: true } });
	assert.equal(edit.message.protocolMessage.type, proto.Message.ProtocolMessage.Type.MESSAGE_EDIT);
	const raw = await generate({ rawMessage: { conversation: 'raw' } });
	assert.equal(raw.message.conversation, 'raw');
});
