'use strict';
/**
 * Interactive + Carousel message layer.
 *
 *  builder (InteractiveBuilder / CarouselBuilder)
 *      -> plain spec  ({ interactive: {...} } / { carousel: {...} })
 *      -> validator + serializer (serializeInteractive / serializeCarousel)
 *      -> WAProto `interactiveMessage`
 *      -> sender (sock.sendMessage, which adds the biz/native_flow relay node)
 *
 * The serializer never touches the network itself: media upload is delegated
 * to `options.prepareMedia` (generateWAMessageContent passes Baileys'
 * prepareWAMessageMedia), so it can be unit-tested and reused.
 */
Object.defineProperty(exports, '__esModule', { value: true });

const v = require('./validators');
const { NativeFlow, serializeButtons, serializeMessageParams } = require('./native-flow');

const MAX_CAROUSEL_CARDS = 10;
const HEADER_MEDIA = ['image', 'video', 'document'];

const pickHeaderMedia = (spec, path) => {
	const present = HEADER_MEDIA.filter(key => spec[key] !== undefined && spec[key] !== null);
	const prepared = ['imageMessage', 'videoMessage', 'documentMessage'].filter(key => spec[key]);
	if (present.length + prepared.length + (spec.location ? 1 : 0) > 1) {
		throw new v.AdvancedMessageError('only one header media (image, video, document or location) is allowed', { path, code: 'MULTIPLE_MEDIA' });
	}
	return present[0] || prepared[0] || (spec.location ? 'location' : undefined);
};

const buildHeader = async (spec, path, options) => {
	const header = {
		title: v.optionalString(spec.title, `${path}.title`) ?? '',
		subtitle: v.optionalString(spec.subtitle, `${path}.subtitle`) ?? '',
		hasMediaAttachment: false,
	};
	const media = pickHeaderMedia(spec, path);
	if (!media) return header;
	header.hasMediaAttachment = true;
	if (media === 'location') {
		const loc = v.requireObject(spec.location, `${path}.location`);
		const lat = Number(loc.degreesLatitude ?? loc.latitude ?? 0);
		const lng = Number(loc.degreesLongitude ?? loc.longitude ?? 0);
		if (!Number.isFinite(lat) || lat < -90 || lat > 90) throw new v.AdvancedMessageError('latitude must be between -90 and 90', { path: `${path}.location` });
		if (!Number.isFinite(lng) || lng < -180 || lng > 180) throw new v.AdvancedMessageError('longitude must be between -180 and 180', { path: `${path}.location` });
		header.locationMessage = { degreesLatitude: lat, degreesLongitude: lng, name: loc.name, address: loc.address, jpegThumbnail: loc.jpegThumbnail };
		return header;
	}
	if (media.endsWith('Message')) {
		header[media] = v.requireObject(spec[media], `${path}.${media}`);
		return header;
	}
	if (typeof options.prepareMedia !== 'function') {
		throw new v.AdvancedMessageError(`header ${media} needs media upload; send it through sock.sendMessage`, { path: `${path}.${media}`, code: 'NO_UPLOADER' });
	}
	const source = v.normalizeMediaSource(spec[media], `${path}.${media}`);
	const extra = spec.mediaOptions ? v.requireObject(spec.mediaOptions, `${path}.mediaOptions`) : {};
	if (media === 'document' && spec.fileName) extra.fileName = v.requireString(spec.fileName, `${path}.fileName`);
	if (spec.mimetype) extra.mimetype = v.requireString(spec.mimetype, `${path}.mimetype`);
	const prepared = await options.prepareMedia({ [media]: source, ...extra }, options);
	const key = `${media}Message`;
	if (!prepared?.[key]) throw new v.AdvancedMessageError(`media upload did not return ${key}`, { path: `${path}.${media}`, code: 'UPLOAD_FAILED' });
	header[key] = prepared[key];
	return header;
};

const bodyText = (spec, path, required) => {
	const text = spec.body ?? spec.text;
	if (text === undefined || text === null) {
		if (required) throw new v.AdvancedMessageError('body text is required', { path: `${path}.body` });
		return '';
	}
	return v.requireString(text, `${path}.body`, { allowEmpty: !required });
};

const serializeNativeFlow = (spec, path) => {
	const buttons = spec.buttons instanceof NativeFlow ? spec.buttons.toJSON() : (spec.buttons ?? []);
	const messageParamsJson = serializeMessageParams(spec.messageParams ?? (spec.buttons instanceof NativeFlow ? spec.buttons._messageParams : undefined), `${path}.messageParams`);
	return { buttons: serializeButtons(buttons, `${path}.buttons`), messageVersion: 1, ...(messageParamsJson ? { messageParamsJson } : {}) };
};

/** Serialize an `interactive` spec into a WAProto InteractiveMessage object. */
const serializeInteractive = async (spec, options = {}, path = 'interactive') => {
	if (spec && typeof spec.toSpec === 'function') spec = spec.toSpec();
	v.requireObject(spec, path);
	const nativeFlowMessage = serializeNativeFlow(spec, path);
	const message = {
		header: await buildHeader(spec, `${path}`, options),
		body: { text: bodyText(spec, path, !spec.allowEmptyBody) },
		nativeFlowMessage,
	};
	const footer = v.optionalString(spec.footer, `${path}.footer`);
	if (footer) message.footer = { text: footer };
	if (spec.contextInfo) message.contextInfo = { ...v.requireObject(spec.contextInfo, `${path}.contextInfo`) };
	return message;
};

/** Serialize a `carousel` spec into a WAProto InteractiveMessage with carouselMessage. */
const serializeCarousel = async (spec, options = {}, path = 'carousel') => {
	if (spec && typeof spec.toSpec === 'function') spec = spec.toSpec();
	v.requireObject(spec, path);
	const cards = v.requireArray(spec.cards, `${path}.cards`, { min: 1, max: MAX_CAROUSEL_CARDS });
	const serializedCards = [];
	// sequential upload keeps peak memory at one media buffer at a time
	for (const [index, rawCard] of cards.entries()) {
		const cardPath = `${path}.cards[${index}]`;
		const card = rawCard && typeof rawCard.toSpec === 'function' ? rawCard.toSpec() : rawCard;
		v.requireObject(card, cardPath);
		const media = pickHeaderMedia(card, cardPath);
		if (media !== 'image' && media !== 'video' && media !== 'imageMessage' && media !== 'videoMessage') {
			throw new v.AdvancedMessageError('each carousel card needs an image or video header', { path: cardPath, code: 'MISSING_MEDIA' });
		}
		const serialized = {
			header: await buildHeader(card, cardPath, options),
			body: { text: bodyText(card, cardPath, false) },
			nativeFlowMessage: serializeNativeFlow(card, cardPath),
		};
		const footer = v.optionalString(card.footer, `${cardPath}.footer`);
		if (footer) serialized.footer = { text: footer };
		serializedCards.push(serialized);
	}
	const message = {
		header: { hasMediaAttachment: false },
		body: { text: bodyText(spec, path, false) },
		carouselMessage: { cards: serializedCards, messageVersion: 1 },
	};
	const footer = v.optionalString(spec.footer, `${path}.footer`);
	if (footer) message.footer = { text: footer };
	if (spec.contextInfo) message.contextInfo = { ...v.requireObject(spec.contextInfo, `${path}.contextInfo`) };
	return message;
};

class InteractiveBuilder {
	#sock;
	constructor(sock) {
		this.#sock = sock;
		this._spec = {};
		this._flow = new NativeFlow();
	}
	setTitle(text) { this._spec.title = v.requireString(text, 'title', { allowEmpty: true }); return this; }
	setSubtitle(text) { this._spec.subtitle = v.requireString(text, 'subtitle', { allowEmpty: true }); return this; }
	setBody(text) { this._spec.body = v.requireString(text, 'body', { allowEmpty: true }); return this; }
	setText(text) { return this.setBody(text); }
	setFooter(text) { this._spec.footer = v.requireString(text, 'footer', { allowEmpty: true }); return this; }
	_setMedia(type, source, extra = {}) {
		for (const key of [...HEADER_MEDIA, 'location']) delete this._spec[key];
		if (type === 'location') this._spec.location = v.requireObject(source, 'location');
		else this._spec[type] = v.normalizeMediaSource(source, type);
		if (Object.keys(extra).length) this._spec.mediaOptions = { ...extra };
		else delete this._spec.mediaOptions;
		return this;
	}
	setImage(source, extra) { return this._setMedia('image', source, extra); }
	setVideo(source, extra) { return this._setMedia('video', source, extra); }
	setDocument(source, extra) { return this._setMedia('document', source, extra); }
	setLocation(location) { return this._setMedia('location', location); }
	setContextInfo(contextInfo) { this._spec.contextInfo = { ...v.requireObject(contextInfo, 'contextInfo') }; return this; }
	setMessageParams(params) { this._flow.setMessageParams(params); return this; }
	addButton(button) { this._flow.add(button); return this; }
	addReply(text, id) { this._flow.reply(text, id); return this; }
	addUrl(text, url, options) { this._flow.url(text, url, options); return this; }
	addCall(text, phone) { this._flow.call(text, phone); return this; }
	addCopy(text, code, id) { this._flow.copy(text, code, id); return this; }
	addList(title, sections) { this._flow.list(title, sections); return this; }
	addLocationRequest(text) { this._flow.location(text); return this; }
	get buttons() { return this._flow.toJSON(); }
	toSpec() {
		const spec = { ...this._spec, buttons: this._flow.toJSON() };
		if (this._flow._messageParams !== undefined) spec.messageParams = this._flow._messageParams;
		return spec;
	}
	toContent(extra = {}) { return { ...extra, interactive: this.toSpec() }; }
	async send(jid, options = {}) {
		if (!this.#sock?.sendMessage) throw new v.AdvancedMessageError('a socket is required to send', { code: 'NO_SOCKET' });
		return this.#sock.sendMessage(jid, this.toContent(), options);
	}
}

class CarouselBuilder {
	#sock;
	constructor(sock) {
		this.#sock = sock;
		this._spec = { cards: [] };
	}
	setBody(text) { this._spec.body = v.requireString(text, 'body', { allowEmpty: true }); return this; }
	setText(text) { return this.setBody(text); }
	setFooter(text) { this._spec.footer = v.requireString(text, 'footer', { allowEmpty: true }); return this; }
	setContextInfo(contextInfo) { this._spec.contextInfo = { ...v.requireObject(contextInfo, 'contextInfo') }; return this; }
	addCard(card) {
		if (this._spec.cards.length >= MAX_CAROUSEL_CARDS) throw new v.AdvancedMessageError(`must contain at most ${MAX_CAROUSEL_CARDS} item(s)`, { path: 'cards', code: 'TOO_MANY' });
		const spec = card instanceof InteractiveBuilder ? card.toSpec() : { ...v.requireObject(card, 'card') };
		const media = pickHeaderMedia(spec, `cards[${this._spec.cards.length}]`);
		if (!['image', 'video', 'imageMessage', 'videoMessage'].includes(media)) {
			throw new v.AdvancedMessageError('each carousel card needs an image or video header', { path: `cards[${this._spec.cards.length}]`, code: 'MISSING_MEDIA' });
		}
		if (spec.buttons && !(spec.buttons instanceof NativeFlow)) serializeButtons(spec.buttons, `cards[${this._spec.cards.length}].buttons`);
		this._spec.cards.push(spec);
		return this;
	}
	get size() { return this._spec.cards.length; }
	toSpec() { return { ...this._spec, cards: this._spec.cards.map(card => ({ ...card })) }; }
	toContent(extra = {}) { return { ...extra, carousel: this.toSpec() }; }
	async send(jid, options = {}) {
		if (!this.#sock?.sendMessage) throw new v.AdvancedMessageError('a socket is required to send', { code: 'NO_SOCKET' });
		return this.#sock.sendMessage(jid, this.toContent(), options);
	}
}

module.exports = { MAX_CAROUSEL_CARDS, serializeInteractive, serializeCarousel, InteractiveBuilder, CarouselBuilder };
