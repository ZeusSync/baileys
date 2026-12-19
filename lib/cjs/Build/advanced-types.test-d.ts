/**
 * Compile-time checks for the advanced layer's public types.
 * Run via `npm run typecheck` (tsc --strict); not executed by node --test.
 */
import {
	AdvancedMessageError,
	BUTTON_TYPES,
	CarouselBuilder,
	InteractiveBuilder,
	MAX_CAROUSEL_CARDS,
	NativeFlow,
	attachAdvancedSocketApi,
	makeContextInfo,
	makeExternalAdReply,
	makeNewsletterForwardInfo,
	normalizeNativeFlowButton,
	onEvent,
	parseInteractiveResponse,
	serializeCarousel,
	serializeInteractive,
	serializeNativeFlowButtons,
	unwrapMessage,
	waitForEvent,
	type ButtonSpec,
	type InteractiveSpec,
	type InteractiveResponse,
} from '../Utils/advanced/index.js';

const buttons: ButtonSpec[] = [
	{ id: 'menu', text: 'Menu' },
	{ type: 'url', text: 'Web', url: 'https://example.com' },
	{ type: 'list', title: 'Paket', sections: [{ rows: [{ id: '1gb', title: '1GB' }] }] },
	{ name: 'galaxy_message', params: { flow_id: '1' } },
];
const flow = new NativeFlow(buttons).reply('Ya', 'yes').setMessageParams({ a: 1 });
const flowButtons: ButtonSpec[] = flow.toJSON();
const serialized = serializeNativeFlowButtons(flowButtons);
const normalized: { name: string; params: Record<string, unknown> } = normalizeNativeFlowButton(buttons[0]);
const replyName: 'quick_reply' = BUTTON_TYPES.reply;
const maxCards: 10 = MAX_CAROUSEL_CARDS;

const spec: InteractiveSpec = { body: 'Halo', buttons: flow, location: { degreesLatitude: -6.2, degreesLongitude: 106.8, name: 'Jakarta' } };
const builder = new InteractiveBuilder().setBody('Halo').setImage({ url: 'https://example.com/x.jpg' }).addReply('OK', 'ok');
const carousel = new CarouselBuilder().setBody('Katalog').addCard(builder);
const carouselSize: number = carousel.size;

async function checks(): Promise<void> {
	const interactive: Record<string, any> = await serializeInteractive(spec);
	const cards: Record<string, any> = await serializeCarousel(carousel);
	void interactive;
	void cards;
}

const ctx: Record<string, any> = makeContextInfo({ mentions: ['1@s.whatsapp.net'], externalAdReply: { mediaType: 'image' }, expiration: 60 });
const ad: Record<string, any> = makeExternalAdReply({ mediaType: 2 });
const newsletter = makeNewsletterForwardInfo({ jid: '1@newsletter' });
const response: InteractiveResponse | null = parseInteractiveResponse({ message: {} });
const unwrapped: any = unwrapMessage({ message: {} });

const ev = { on: (_event: string, _listener: (...args: any[]) => void) => ev, off: (_event: string, _listener: (...args: any[]) => void) => ev };
const sock = attachAdvancedSocketApi({ ev, sendMessage: async (_jid: string, _content: any) => ({}) });
const state: 'connecting' | 'open' | 'close' = sock.connectionState;
const off: () => void = onEvent(ev, 'call', () => {});
async function waits(): Promise<void> {
	await waitForEvent(ev, 'messages.upsert', (payload: { type: string }) => payload.type === 'notify', { timeoutMs: 0 });
	await sock.waitForOpen(1000);
}

const error = new AdvancedMessageError('x');
const code: string = error.code;

void [serialized, normalized, replyName, maxCards, ctx, ad, newsletter, response, unwrapped, state, off, code, checks, waits];
