/**
 * Where the long BTC price history read goes. Mirrors `stocks-config.ts`: the
 * choice between the same-origin route and the public upstream lives in one
 * place.
 */

import { isBrowserWithOrigin } from './runtime.js';

/** Same-origin route that serves the validated, thinned BTC history. */
export const BTC_HISTORY_PROXY_PATH = '/api/btc-history';

/**
 * Public blockchain.info chart: the daily average USD market price of BTC from
 * 2009 to today, keyless. `sampled=false` asks for every day; the default
 * samples the series down to one point every four days.
 */
export const btcHistoryPublicUrl =
  'https://api.blockchain.info/charts/market-price?timespan=all&sampled=false&format=json&cors=true';

/**
 * Resolve the URL the long BTC history read should target.
 *
 * Browser: the same-origin route, which fetches the upstream server-side,
 * thins it and answers from a shared cache.
 *
 * Non-browser (SSR/prerender, tests): no origin to resolve a relative path
 * against, so fall back to the public absolute URL.
 *
 * `inBrowser` is a parameter (not read inline) so the resolution is pure and
 * unit-testable for both cases.
 */
export function resolveBtcHistoryUrl(inBrowser: boolean = isBrowserWithOrigin()): string {
  return inBrowser ? BTC_HISTORY_PROXY_PATH : btcHistoryPublicUrl;
}
