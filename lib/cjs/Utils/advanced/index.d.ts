/// <reference types="node" />
/**
 * Type definitions for the advanced message layer of zeusync-baileys.
 * import { InteractiveBuilder } from 'zeusync-baileys/advanced'
 */

export type MediaSource = Buffer | Uint8Array | string | { url: string | URL } | { stream: NodeJS.ReadableStream };

export interface MessageKeyLike {
	id: string;
	remoteJid: string;
	fromMe?: boolean;
	participant?: string;
}

export declare class AdvancedMessageError extends TypeError {
	code: string;
	path?: string;
}

export declare const BUTTON_TYPES: Readonly<{
	reply: 'quick_reply';
	url: 'cta_url';
	call: 'cta_call';
	copy: 'cta_copy';
	list: 'single_select';
	location: 'send_location';
	address: 'address_message';
	reminder: 'cta_reminder';
	cancelReminder: 'cta_cancel_reminder';
}>;

export interface ListRow { id: string; title: string; description?: string; header?: string }
export interface ListSection { title?: string; highlightLabel?: string; rows: ListRow[] }

export type ButtonSpec =
	| { type: 'reply'; text: string; id: string }
	| { id: string; text: string; type?: undefined }
	| { type: 'url'; text: string; url: string; merchantUrl?: string; webviewInteraction?: boolean }
	| { type: 'call'; text: string; phone: string }
	| { type: 'copy'; text: string; code: string; id?: string }
	| { type: 'list'; title: string; sections: ListSection[] }
	| { type: 'location'; text?: string }
	| { type: 'address'; text: string; id?: string }
	| { type: 'reminder' | 'cancelReminder'; text: string; id: string }
	| { name: string; params?: Record<string, unknown> | string };

export interface NativeFlowButtonProto { name: string; buttonParamsJson: string }

export declare class NativeFlow {
	constructor(buttons?: ButtonSpec[]);
	readonly size: number;
	add(button: ButtonSpec): this;
	reply(text: string, id: string): this;
	url(text: string, url: string, options?: { merchantUrl?: string; webviewInteraction?: boolean }): this;
	call(text: string, phone: string): this;
	copy(text: string, code: string, id?: string): this;
	list(title: string, sections: ListSection[]): this;
	location(text?: string): this;
	address(text: string, id?: string): this;
	reminder(text: string, id: string): this;
	cancelReminder(text: string, id: string): this;
	raw(name: string, params?: Record<string, unknown>): this;
	setMessageParams(params: Record<string, unknown> | string): this;
	clear(): this;
	toJSON(): ButtonSpec[];
	serialize(): { buttons: NativeFlowButtonProto[]; messageVersion: 1; messageParamsJson?: string };
}

export declare function normalizeNativeFlowButton(button: ButtonSpec, path?: string): { name: string; params: Record<string, unknown> };
export declare function serializeNativeFlowButtons(buttons: ButtonSpec[], path?: string): NativeFlowButtonProto[];

export interface LocationHeader { degreesLatitude?: number; degreesLongitude?: number; latitude?: number; longitude?: number; name?: string; address?: string; jpegThumbnail?: Buffer }

export interface InteractiveSpec {
	title?: string;
	subtitle?: string;
	body?: string;
	text?: string;
	footer?: string;
	image?: MediaSource;
	video?: MediaSource;
	document?: MediaSource;
	location?: LocationHeader;
	fileName?: string;
	mimetype?: string;
	mediaOptions?: Record<string, unknown>;
	buttons?: ButtonSpec[] | NativeFlow;
	messageParams?: Record<string, unknown> | string;
	contextInfo?: Record<string, unknown>;
	allowEmptyBody?: boolean;
}

export interface CarouselCardSpec extends Omit<InteractiveSpec, 'document' | 'location' | 'allowEmptyBody'> {}

export interface CarouselSpec {
	body?: string;
	text?: string;
	footer?: string;
	cards: Array<CarouselCardSpec | InteractiveBuilder>;
	contextInfo?: Record<string, unknown>;
}

export declare const MAX_CAROUSEL_CARDS: 10;

export interface SerializeOptions {
	prepareMedia?: (media: Record<string, unknown>, options: any) => Promise<Record<string, any>>;
	[key: string]: unknown;
}

export declare function serializeInteractive(spec: InteractiveSpec | InteractiveBuilder, options?: SerializeOptions): Promise<Record<string, any>>;
export declare function serializeCarousel(spec: CarouselSpec | CarouselBuilder, options?: SerializeOptions): Promise<Record<string, any>>;

interface SocketLike { sendMessage(jid: string, content: any, options?: any): Promise<any> }

export declare class InteractiveBuilder {
	constructor(sock?: SocketLike);
	readonly buttons: ButtonSpec[];
	setTitle(text: string): this;
	setSubtitle(text: string): this;
	setBody(text: string): this;
	setText(text: string): this;
	setFooter(text: string): this;
	setImage(source: MediaSource, extra?: Record<string, unknown>): this;
	setVideo(source: MediaSource, extra?: Record<string, unknown>): this;
	setDocument(source: MediaSource, extra?: { fileName?: string; mimetype?: string; [key: string]: unknown }): this;
	setLocation(location: LocationHeader): this;
	setContextInfo(contextInfo: Record<string, unknown>): this;
	setMessageParams(params: Record<string, unknown> | string): this;
	addButton(button: ButtonSpec): this;
	addReply(text: string, id: string): this;
	addUrl(text: string, url: string, options?: { merchantUrl?: string; webviewInteraction?: boolean }): this;
	addCall(text: string, phone: string): this;
	addCopy(text: string, code: string, id?: string): this;
	addList(title: string, sections: ListSection[]): this;
	addLocationRequest(text?: string): this;
	toSpec(): InteractiveSpec;
	toContent<T extends object>(extra?: T): T & { interactive: InteractiveSpec };
	send(jid: string, options?: Record<string, unknown>): Promise<any>;
}

export declare class CarouselBuilder {
	constructor(sock?: SocketLike);
	readonly size: number;
	setBody(text: string): this;
	setText(text: string): this;
	setFooter(text: string): this;
	setContextInfo(contextInfo: Record<string, unknown>): this;
	addCard(card: CarouselCardSpec | InteractiveBuilder): this;
	toSpec(): CarouselSpec;
	toContent<T extends object>(extra?: T): T & { carousel: CarouselSpec };
	send(jid: string, options?: Record<string, unknown>): Promise<any>;
}

export interface ExternalAdReplyInput {
	title?: string;
	body?: string;
	mediaType?: 'none' | 'image' | 'video' | 0 | 1 | 2;
	thumbnailUrl?: string;
	mediaUrl?: string;
	thumbnail?: Buffer;
	sourceUrl?: string;
	sourceId?: string;
	sourceType?: string;
	renderLargerThumbnail?: boolean;
	showAdAttribution?: boolean;
	containsAutoReply?: boolean;
}

export interface NewsletterForwardInput { jid: string; name?: string; serverMessageId?: number }

export interface ContextInfoInput {
	mentions?: string[];
	forwarded?: boolean | number;
	externalAdReply?: ExternalAdReplyInput;
	newsletter?: NewsletterForwardInput;
	expiration?: number;
	extra?: Record<string, unknown>;
}

export declare function makeContextInfo(input?: ContextInfoInput): Record<string, any>;
export declare function makeExternalAdReply(input: ExternalAdReplyInput): Record<string, any>;
export declare function makeNewsletterForwardInfo(input: NewsletterForwardInput): { newsletterJid: string; newsletterName?: string; serverMessageId?: number };

export interface InteractiveResponse {
	type: 'buttons' | 'template' | 'list' | 'native_flow';
	id?: string;
	text?: string;
	name?: string;
	params?: Record<string, unknown>;
	index?: number;
	cardIndex?: number;
	contextInfo?: Record<string, unknown>;
}

export declare function parseInteractiveResponse(message: any): InteractiveResponse | null;
export declare function unwrapMessage(message: any): any;

/** timeoutMs defaults to 60000; 0 or Infinity waits without a timeout; negative/NaN throws. */
export interface WaitForEventOptions { timeoutMs?: number; signal?: AbortSignal }
interface EventEmitterLike { on(event: string, listener: (...args: any[]) => void): any; off(event: string, listener: (...args: any[]) => void): any }

export declare function waitForEvent<T = any>(ev: EventEmitterLike, event: string, predicate?: (payload: T) => boolean | Promise<boolean>, options?: WaitForEventOptions): Promise<T>;
export declare function onEvent(ev: EventEmitterLike, event: string, handler: (...args: any[]) => void): () => void;

/** Members added to the socket returned by makeWASocket. */
export interface AdvancedSocketApi {
	readonly connectionState: 'connecting' | 'open' | 'close';
	react(key: MessageKeyLike, emoji: string, options?: Record<string, unknown>): Promise<any>;
	unreact(key: MessageKeyLike, options?: Record<string, unknown>): Promise<any>;
	editMessage(key: MessageKeyLike, content: string | Record<string, unknown>, options?: Record<string, unknown>): Promise<any>;
	sendInteractive(jid: string, spec: InteractiveSpec | InteractiveBuilder, options?: Record<string, unknown>): Promise<any>;
	sendCarousel(jid: string, spec: CarouselSpec | CarouselBuilder, options?: Record<string, unknown>): Promise<any>;
	onEvent(event: string, handler: (...args: any[]) => void): () => void;
	waitForEvent<T = any>(event: string, predicate?: (payload: T) => boolean | Promise<boolean>, options?: WaitForEventOptions): Promise<T>;
	waitForOpen(timeoutMs?: number): Promise<void>;
	onButtonResponse(handler: (response: InteractiveResponse, message: any, type: string) => unknown): () => void;
}

export declare function attachAdvancedSocketApi<T extends { ev: EventEmitterLike; sendMessage: SocketLike['sendMessage'] }>(sock: T): T & AdvancedSocketApi;
