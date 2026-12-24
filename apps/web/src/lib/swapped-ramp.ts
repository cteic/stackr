/**
 * Swapped Ramp: a third-party widget that sells crypto for card, bank and local
 * payment methods and delivers it to an address the buyer already controls.
 * Stackr frames the widget and passes it a receiving address. Swapped takes the
 * payment, runs identity checks and sends the coins; stackr never holds funds.
 *
 * This module is the client-safe half: the hosts the widget is served from. The
 * assets on offer are shared with the extension and the native app and live in
 * `@stackr/features/ramp`. Signing lives in `swapped-sign.ts` and runs only on
 * the server.
 */
export const SWAPPED_LIVE_ORIGIN = 'https://widget.swapped.com';
export const SWAPPED_SANDBOX_ORIGIN = 'https://sandbox.swapped.com';

/** Every origin the widget can be framed from. The CSP `frame-src` is built from this. */
export const SWAPPED_FRAME_ORIGINS: readonly string[] = [
  SWAPPED_LIVE_ORIGIN,
  SWAPPED_SANDBOX_ORIGIN,
];

/**
 * The `allow` list Swapped documents for the buy widget. Camera is for the
 * identity check and payment is for Apple Pay and Google Pay.
 */
export const SWAPPED_FRAME_ALLOW =
  'accelerometer; autoplay; camera; encrypted-media; gyroscope; payment; clipboard-read; clipboard-write';

/** How long the checkout request may take, body included, before it counts as failed. */
export const SWAPPED_CHECKOUT_TIMEOUT_MS = 15_000;
