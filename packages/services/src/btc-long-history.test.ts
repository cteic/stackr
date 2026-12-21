import type { PriceHistoryPoint } from '@stackr/models';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BTC_HISTORY_PROXY_PATH, btcHistoryPublicUrl } from './btc-history-config';
import {
  appendDailyCloses,
  BTC_HISTORY_DAILY_WINDOW_MS,
  buildBtcLongHistory,
  fetchBtcLongHistory,
  normalizeBlockchainInfoChart,
  thinToWeekly,
  topUpBtcLongHistory,
} from './btc-long-history';
import { isServiceException } from './service-error';

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
const DAY_S = 86_400;

// A week boundary well after the epoch, so bucket maths is easy to read.
const WEEK_START = 2_000 * WEEK_MS;

/** `count` consecutive daily points starting at `start`, priced 1, 2, 3, ... */
function dailyPoints(start: number, count: number): PriceHistoryPoint[] {
  return Array.from({ length: count }, (_, index) => ({
    timestamp: start + index * DAY_MS,
    price: index + 1,
  }));
}

describe('normalizeBlockchainInfoChart', () => {
  it('converts seconds to milliseconds', () => {
    expect(normalizeBlockchainInfoChart({ values: [{ x: 1282089600, y: 0.07 }] })).toEqual([
      { timestamp: 1282089600000, price: 0.07 },
    ]);
  });

  it('drops zero and negative prices', () => {
    const points = normalizeBlockchainInfoChart({
      values: [
        { x: 1230940800, y: 0 },
        { x: 1231027200, y: -1 },
        { x: 1282089600, y: 0.07 },
      ],
    });

    expect(points).toEqual([{ timestamp: 1282089600000, price: 0.07 }]);
  });

  it('returns the points oldest first', () => {
    const points = normalizeBlockchainInfoChart({
      values: [
        { x: 3 * DAY_S, y: 3 },
        { x: 1 * DAY_S, y: 1 },
        { x: 2 * DAY_S, y: 2 },
      ],
    });

    expect(points.map((point) => point.price)).toEqual([1, 2, 3]);
  });
});

describe('thinToWeekly', () => {
  it('keeps every point inside the daily window', () => {
    const points = dailyPoints(WEEK_START, 14);
    const now = WEEK_START + 14 * DAY_MS;

    expect(thinToWeekly(points, now)).toEqual(points);
  });

  it('keeps one point per week before the daily window', () => {
    const points = dailyPoints(WEEK_START, 21);
    const now = WEEK_START + 21 * DAY_MS + BTC_HISTORY_DAILY_WINDOW_MS;

    expect(thinToWeekly(points, now)).toHaveLength(3);
  });

  it('keeps the last point of each week', () => {
    const points = dailyPoints(WEEK_START, 14);
    const now = WEEK_START + 14 * DAY_MS + BTC_HISTORY_DAILY_WINDOW_MS;

    expect(thinToWeekly(points, now).map((point) => point.price)).toEqual([7, 14]);
  });

  it('thins the old part and leaves the recent part daily', () => {
    const points = dailyPoints(WEEK_START, 28);
    const cutoff = WEEK_START + 14 * DAY_MS;

    const thinned = thinToWeekly(points, cutoff + 10 * DAY_MS, 10 * DAY_MS);

    expect(thinned.map((point) => point.price)).toEqual([
      7, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28,
    ]);
  });

  it('treats a point exactly on the cutoff as recent', () => {
    const points = dailyPoints(WEEK_START, 3);

    const thinned = thinToWeekly(points, WEEK_START + DAY_MS + 10 * DAY_MS, 10 * DAY_MS);

    expect(thinned).toEqual(points);
  });

  it('returns an empty series unchanged', () => {
    expect(thinToWeekly([], WEEK_START)).toEqual([]);
  });
});

describe('buildBtcLongHistory', () => {
  it('validates, drops unpriced days and thins in one pass', () => {
    const values = [
      { x: WEEK_START / 1000 - DAY_S, y: 0 },
      ...Array.from({ length: 7 }, (_, index) => ({
        x: WEEK_START / 1000 + index * DAY_S,
        y: index + 1,
      })),
    ];
    const now = WEEK_START + 7 * DAY_MS + BTC_HISTORY_DAILY_WINDOW_MS;

    expect(buildBtcLongHistory({ values }, now)).toEqual([
      { timestamp: WEEK_START + 6 * DAY_MS, price: 7 },
    ]);
  });

  it('rejects a payload that is not a chart', () => {
    expect(() => buildBtcLongHistory({ status: 'error' }, WEEK_START)).toThrow(
      /btcLongHistory\.build\(ingress\)/
    );
  });

  it('rejects a point whose price is not a number', () => {
    expect(() => buildBtcLongHistory({ values: [{ x: 1, y: '0.07' }] }, WEEK_START)).toThrow(
      /btcLongHistory\.build\(ingress\)/
    );
  });

  it('rejects a chart with no positive price', () => {
    expect(() => buildBtcLongHistory({ values: [{ x: 1, y: 0 }] }, WEEK_START)).toThrow(
      /no priced points/
    );
  });
});

describe('appendDailyCloses', () => {
  const NOW = Date.UTC(2026, 11, 20, 15);
  const TODAY = Date.UTC(2026, 11, 20);

  function candle(time: number, close: number) {
    return { time, open: close, high: close, low: close, close, volume: 1 };
  }

  it('adds the closed days after the last history point', () => {
    const history = [{ timestamp: TODAY - 11 * DAY_MS, price: 47_253 }];
    const candles = [12, 11, 10, 2, 1].map((back) => candle(TODAY - back * DAY_MS, 40_000 + back));

    expect(appendDailyCloses(history, candles, NOW)).toEqual([
      { timestamp: TODAY - 11 * DAY_MS, price: 47_253 },
      { timestamp: TODAY - 10 * DAY_MS, price: 40_010 },
      { timestamp: TODAY - 2 * DAY_MS, price: 40_002 },
      { timestamp: TODAY - DAY_MS, price: 40_001 },
    ]);
  });

  it('leaves out the candle for today, which is still forming', () => {
    const history = [{ timestamp: TODAY - 2 * DAY_MS, price: 1 }];
    const candles = [candle(TODAY - DAY_MS, 2), candle(TODAY, 3)];

    expect(appendDailyCloses(history, candles, NOW).map((point) => point.price)).toEqual([1, 2]);
  });

  it('keeps the history as it is when it already reaches yesterday', () => {
    const history = [{ timestamp: TODAY - DAY_MS, price: 1 }];

    expect(appendDailyCloses(history, [candle(TODAY - DAY_MS, 2)], NOW)).toEqual(history);
  });
});

describe('fetchBtcLongHistory', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubFetch(body: unknown, status: number = 200) {
    const fetchMock = vi.fn(async (_url: string) => Response.json(body, { status }));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('reads the thinned series from the same-origin route in the browser', async () => {
    const series = [
      { timestamp: 1282089600000, price: 0.07 },
      { timestamp: 1282694400000, price: 0.066 },
    ];
    const fetchMock = stubFetch(series);

    await expect(fetchBtcLongHistory(true)).resolves.toEqual(series);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(BTC_HISTORY_PROXY_PATH);
  });

  it('rejects a route response that is not a price series', async () => {
    stubFetch({ error: 'upstream error' });

    await expect(fetchBtcLongHistory(true)).rejects.toThrow(/btcLongHistory\.fetch\(ingress\)/);
  });

  it('builds the series from the public upstream outside the browser', async () => {
    const nowSeconds = Math.floor(Date.now() / 1000);
    const fetchMock = stubFetch({
      values: [
        { x: nowSeconds - 2 * DAY_S, y: 0 },
        { x: nowSeconds - DAY_S, y: 50_000 },
        { x: nowSeconds, y: 51_000 },
      ],
    });

    const points = await fetchBtcLongHistory(false);

    expect(fetchMock.mock.calls[0]?.[0]).toBe(btcHistoryPublicUrl);
    expect(points.map((point) => point.price)).toEqual([50_000, 51_000]);
  });

  it('tops up the public upstream with Kraken daily closes outside the browser', async () => {
    const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
    const fetchMock = vi.fn(async (url: string) =>
      url.startsWith('https://api.kraken.com/')
        ? Response.json({
            error: [],
            result: {
              XXBTZUSD: [
                [(today - DAY_MS) / 1000, '1', '1', '1', '52000', '1', '1', 1],
                [today / 1000, '1', '1', '1', '53000', '1', '1', 1],
              ],
              last: today / 1000,
            },
          })
        : Response.json({ values: [{ x: (today - 3 * DAY_MS) / 1000, y: 50_000 }] })
    );
    vi.stubGlobal('fetch', fetchMock);

    const points = await fetchBtcLongHistory(false);

    expect(points).toEqual([
      { timestamp: today - 3 * DAY_MS, price: 50_000 },
      { timestamp: today - DAY_MS, price: 52_000 },
    ]);
  });

  it('returns the series without the top-up when Kraken does not answer in time', async () => {
    const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
    const history = [{ timestamp: today - 3 * DAY_MS, price: 50_000 }];
    let krakenSignal: AbortSignal | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) => {
        krakenSignal = init?.signal ?? undefined;
        return new Promise<Response>(() => {});
      })
    );

    const result = await topUpBtcLongHistory(history, Date.now(), 20);

    expect(result).toEqual({ points: history, toppedUp: false });
    expect(krakenSignal?.aborted).toBe(true);
  });

  it.each([
    { name: 'without a document', document: undefined },
    { name: 'with a document shim', document: {} },
  ])('uses the public upstream in React Native $name', async ({ document }) => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('document', document);
    vi.stubGlobal('navigator', { product: 'ReactNative' });
    const nowSeconds = Math.floor(Date.now() / 1000);
    const fetchMock = stubFetch({ values: [{ x: nowSeconds, y: 51_000 }] });

    const points = await fetchBtcLongHistory();

    expect(fetchMock.mock.calls[0]?.[0]).toBe(btcHistoryPublicUrl);
    expect(points.map((point) => point.price)).toEqual([51_000]);
  });

  it('uses the public upstream when a window shim has no DOM or React Native marker', async () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('document', undefined);
    vi.stubGlobal('navigator', undefined);
    const nowSeconds = Math.floor(Date.now() / 1000);
    const fetchMock = stubFetch({ values: [{ x: nowSeconds, y: 51_000 }] });

    const points = await fetchBtcLongHistory();

    expect(fetchMock.mock.calls[0]?.[0]).toBe(btcHistoryPublicUrl);
    expect(points.map((point) => point.price)).toEqual([51_000]);
  });

  it('keeps the web request on the same origin when it detects the DOM', async () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('document', {});
    vi.stubGlobal('navigator', { product: 'Gecko' });
    const points = [{ timestamp: 1282089600000, price: 0.07 }];
    const fetchMock = stubFetch(points);

    await expect(fetchBtcLongHistory()).resolves.toEqual(points);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(BTC_HISTORY_PROXY_PATH);
  });

  it('maps a 429 from the route to rate-limited', async () => {
    stubFetch({ error: 'rate limit exceeded' }, 429);

    await expect(fetchBtcLongHistory(true)).rejects.toSatisfy(
      (error) => isServiceException(error) && error.serviceError.kind === 'rate-limited'
    );
  });
});
