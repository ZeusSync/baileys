'use strict';
/**
 * Advanced message layer — public entry.
 * Also available as `require('zeusync-baileys/advanced')`.
 */
Object.defineProperty(exports, '__esModule', { value: true });

const validators = require('./validators');
const nativeFlow = require('./native-flow');
const interactive = require('./interactive');
const context = require('./context');
const responses = require('./responses');
const socketExtensions = require('./socket-extensions');

module.exports = {
	__esModule: true,
	AdvancedMessageError: validators.AdvancedMessageError,
	BUTTON_TYPES: nativeFlow.BUTTON_TYPES,
	NativeFlow: nativeFlow.NativeFlow,
	normalizeNativeFlowButton: nativeFlow.normalizeButton,
	serializeNativeFlowButtons: nativeFlow.serializeButtons,
	MAX_CAROUSEL_CARDS: interactive.MAX_CAROUSEL_CARDS,
	InteractiveBuilder: interactive.InteractiveBuilder,
	CarouselBuilder: interactive.CarouselBuilder,
	serializeInteractive: interactive.serializeInteractive,
	serializeCarousel: interactive.serializeCarousel,
	makeContextInfo: context.makeContextInfo,
	makeExternalAdReply: context.makeExternalAdReply,
	makeNewsletterForwardInfo: context.makeNewsletterForwardInfo,
	parseInteractiveResponse: responses.parseInteractiveResponse,
	unwrapMessage: responses.unwrapMessage,
	attachAdvancedSocketApi: socketExtensions.attachAdvancedSocketApi,
	waitForEvent: socketExtensions.waitForEvent,
	onEvent: socketExtensions.onEvent,
};
