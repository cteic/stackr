import type { Page } from '@playwright/test';

/**
 * Stand-ins for the public market data the two-asset tour reads: CoinGecko
 * prices and history, and the Kraken BTC/EUR book. With these in place the
 * tour's figures are fixed numbers, whatever the market is doing.
 */

/** BTC at €90,000 and STX at €0.50: 1.425 BTC and 18,500 STX make €137,500. */
export const LIVE_BTC_EUR = 90_000;
export const LIVE_STX_EUR = 0.5;
export const LIVE_TOTAL = '€137,500';
export const LIVE_BID = 89_990.12;
export const LIVE_ASK = 90_000.62;

function hasExactParams(url: URL, expected: Record<string, readonly string[]>): boolean {
  const keys = [...url.searchParams.keys()];
  if (keys.length !== Object.keys(expected).length) return false;
  return keys.every((key) => {
    const allowed = expected[key];
    const values = url.searchParams.getAll(key);
    return allowed !== undefined && values.length === 1 && allowed.includes(values[0] ?? '');
  });
}

/**
 * True only for the exact lookups the tour sends: BTC and STX prices with
 * their 24h change in EUR, or a 1, 7 or 30 day EUR history for one of them.
 * Another coin, another currency or any extra parameter is not exempt.
 */
export function isTourMarketRequest(url: URL): boolean {
  if (url.protocol !== 'https:' || url.hostname !== 'api.coingecko.com') return false;
  if (url.pathname === '/api/v3/simple/price') {
    return hasExactParams(url, {
      ids: ['bitcoin,blockstack'],
      vs_currencies: ['eur,usd'],
      include_24hr_change: ['true'],
    });
  }
  if (!/^\/api\/v3\/coins\/(bitcoin|blockstack)\/market_chart$/.test(url.pathname)) return false;
  return hasExactParams(url, { vs_currency: ['eur'], days: ['1', '7', '30'] });
}

/** The parts of a Playwright request the exemption reads. */
export interface ObservedRequest {
  method(): string;
  url(): string;
  postData(): string | null;
}

/**
 * True only for a bodyless GET of an exact tour lookup. A POST, or any
 * request with a body, to the same URL could carry an address, so it is
 * never exempt from the request check.
 */
export function isExemptTourRequest(request: ObservedRequest): boolean {
  if (request.method() !== 'GET' || (request.postData() ?? '') !== '') return false;
  return isTourMarketRequest(new URL(request.url()));
}

/** The price lookup and the book both fail: the tour must show its labelled sample. */
export async function blockTourMarket(page: Page) {
  await page.route('**/api.coingecko.com/**', (route) => route.abort());
  await page.routeWebSocket('wss://ws.kraken.com/v2', (socket) => socket.close());
}

function history(url: URL, now: number, last: number) {
  const days = Number(url.searchParams.get('days') ?? '1');
  const step = days <= 1 ? 5 * 60_000 : 60 * 60_000;
  const count = Math.floor((days * 86_400_000) / step);
  const start = now - count * step;
  // A gentle rise into the current price, so the chart has a shape.
  return Array.from({ length: count + 1 }, (_, index) => [
    start + index * step,
    last * (0.97 + (0.03 * index) / count),
  ]);
}

/** Serve fixed prices, history and a fixed Kraken book. */
export async function serveTourMarket(page: Page) {
  const now = Date.now();
  await page.route('**/api.coingecko.com/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/v3/simple/price') {
      return route.fulfill({
        json: {
          bitcoin: { eur: LIVE_BTC_EUR, usd: 97_000, usd_24h_change: 1.25 },
          blockstack: { eur: LIVE_STX_EUR, usd: 0.54, usd_24h_change: -3.5 },
        },
      });
    }
    const coin = /\/coins\/([a-z]+)\/market_chart$/.exec(url.pathname)?.[1];
    if (coin === 'bitcoin' || coin === 'blockstack') {
      const last = coin === 'bitcoin' ? LIVE_BTC_EUR : LIVE_STX_EUR;
      return route.fulfill({ json: { prices: history(url, now, last) } });
    }
    return route.abort();
  });
  await page.routeWebSocket('wss://ws.kraken.com/v2', (socket) => {
    socket.onMessage((message) => {
      if (typeof message !== 'string' || !message.includes('"channel":"book"')) return;
      socket.send(
        JSON.stringify({
          channel: 'book',
          type: 'snapshot',
          data: [
            {
              symbol: 'BTC/EUR',
              bids: [
                { price: LIVE_BID, qty: 0.4 },
                { price: 89_980, qty: 1.2 },
                { price: 89_950, qty: 2 },
              ],
              asks: [
                { price: LIVE_ASK, qty: 0.3 },
                { price: 90_010, qty: 1.1 },
                { price: 90_050, qty: 2.5 },
              ],
            },
          ],
        })
      );
    });
  });
}
