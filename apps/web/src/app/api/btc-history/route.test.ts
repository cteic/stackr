import { PriceHistoryPointSchema } from '@stackr/models';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

// Outside the Workers runtime getCloudflareContext throws; the rate limiter
// then falls back to its in-isolate window, which is the path tested here.
vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: vi.fn(() => {
    throw new Error('not in workers runtime');
  }),
}));

const { GET } = await import('./route');

const DAY_S = 86_400;
const DAY_MS = 86_400_000;
const NOW = Date.UTC(2026, 11, 8);
const NOW_S = NOW / 1000;

// A legitimate first-party browser fetch carries `sec-fetch-site: same-origin`
// and, behind Cloudflare, a resolved `cf-connecting-ip`.
function routeRequest(headers: Record<string, string> = {}, query: string = ''): Request {
  return new Request(`https://stackr.ie/api/btc-history${query}`, {
    method: 'GET',
    headers: {
      'sec-fetch-site': 'same-origin',
      'cf-connecting-ip': '203.0.113.20',
      ...headers,
    },
  });
}

/** `days` consecutive daily points ending today, priced 1, 2, 3, ... */
function upstreamChart(days: number): { values: Array<{ x: number; y: number }> } {
  return {
    values: Array.from({ length: days }, (_, index) => ({
      x: NOW_S - (days - 1 - index) * DAY_S,
      y: index + 1,
    })),
  };
}

/** A Kraken OHLC body holding one daily candle per `[dayStartSeconds, close]`. */
function krakenDaily(closes: Array<[number, string]>) {
  return {
    error: [],
    result: {
      XXBTZUSD: closes.map(([time, close]) => [time, close, close, close, close, close, '1', 1]),
      last: closes.at(-1)?.[0] ?? 0,
    },
  };
}

/**
 * Answer blockchain.info with `body` and Kraken with `kraken`. Kraken defaults
 * to no candles, so a test about blockchain.info alone is not topped up.
 */
function stubUpstream(body: unknown, status: number = 200, kraken: unknown = krakenDaily([])) {
  const fetchMock = vi.fn(async (url: string) =>
    url.startsWith('https://api.kraken.com/')
      ? Response.json(kraken)
      : Response.json(body, { status })
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function blockchainCalls(fetchMock: ReturnType<typeof stubUpstream>) {
  return fetchMock.mock.calls.filter(([url]) => url.includes('api.blockchain.info'));
}

async function readSeries(res: Response) {
  return z.array(PriceHistoryPointSchema).parse(await res.json());
}

describe('GET /api/btc-history', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('fetches the unsampled upstream chart', async () => {
    const fetchMock = stubUpstream(upstreamChart(3));
    const res = await GET(routeRequest());
    expect(res.status).toBe(200);
    expect(blockchainCalls(fetchMock)).toHaveLength(1);
    expect(blockchainCalls(fetchMock)[0]?.[0]).toContain('api.blockchain.info/charts/market-price');
    expect(blockchainCalls(fetchMock)[0]?.[0]).toContain('sampled=false');
  });

  it('adds Kraken daily closes for the days blockchain.info has not published', async () => {
    // blockchain.info stops five days before today; Kraken has every day to
    // today, and today's candle is still forming.
    const chart = { values: [6, 5].map((back) => ({ x: NOW_S - back * DAY_S, y: 100 })) };
    const fetchMock = stubUpstream(
      chart,
      200,
      krakenDaily([
        [NOW_S - 5 * DAY_S, '101'],
        [NOW_S - 4 * DAY_S, '102'],
        [NOW_S - 3 * DAY_S, '103'],
        [NOW_S - 2 * DAY_S, '104'],
        [NOW_S - DAY_S, '105'],
        [NOW_S, '106'],
      ])
    );

    const series = await readSeries(await GET(routeRequest()));

    expect(fetchMock.mock.calls.some(([url]) => url.includes('pair=XBTUSD&interval=1440'))).toBe(
      true
    );
    expect(series.at(-1)).toEqual({ timestamp: NOW - DAY_MS, price: 105 });
    expect(series.map((point) => point.price)).toEqual([100, 100, 102, 103, 104, 105]);
  });

  it('serves the blockchain.info series for a shorter time when Kraken fails', async () => {
    stubUpstream(upstreamChart(3), 200, { error: ['EService:Unavailable'] });

    const res = await GET(routeRequest());

    expect(res.status).toBe(200);
    expect(await readSeries(res)).toHaveLength(3);
    expect(res.headers.get('cache-control')).toBe(
      'public, max-age=600, s-maxage=3600, stale-while-revalidate=604800'
    );
  });

  it('returns price points with millisecond timestamps', async () => {
    stubUpstream(upstreamChart(2));
    const series = await readSeries(await GET(routeRequest()));
    expect(series).toEqual([
      { timestamp: NOW - DAY_MS, price: 1 },
      { timestamp: NOW, price: 2 },
    ]);
  });

  it('drops days with no positive price', async () => {
    stubUpstream({
      values: [
        { x: NOW_S - 2 * DAY_S, y: 0 },
        { x: NOW_S - DAY_S, y: 0.07 },
        { x: NOW_S, y: 0.08 },
      ],
    });

    const series = await readSeries(await GET(routeRequest()));

    expect(series.map((point) => point.price)).toEqual([0.07, 0.08]);
  });

  it('keeps the last two years daily and thins older points to weekly', async () => {
    stubUpstream(upstreamChart(1500));

    const series = await readSeries(await GET(routeRequest()));
    const cutoff = NOW - 730 * DAY_MS;
    const recent = series.filter((point) => point.timestamp >= cutoff);
    const older = series.filter((point) => point.timestamp < cutoff);

    expect(recent).toHaveLength(731);
    // 769 older daily points span 110 or 111 seven-day buckets.
    expect(older.length).toBeGreaterThanOrEqual(110);
    expect(older.length).toBeLessThanOrEqual(111);
    for (let index = 1; index < older.length - 1; index += 1) {
      expect((older[index]?.timestamp ?? 0) - (older[index - 1]?.timestamp ?? 0)).toBe(7 * DAY_MS);
    }
  });

  it('marks the series cacheable for a day at the edge', async () => {
    stubUpstream(upstreamChart(3));

    const res = await GET(routeRequest());

    expect(res.headers.get('cache-control')).toBe(
      'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800'
    );
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('refuses cross-origin requests', async () => {
    const fetchMock = stubUpstream(upstreamChart(3));

    const res = await GET(routeRequest({ origin: 'https://evil.example' }));

    expect(res.status).toBe(403);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([{ 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': '' }])(
    'refuses a request that is not same-site: %o',
    async (headers) => {
      const fetchMock = stubUpstream(upstreamChart(3));
      expect((await GET(routeRequest(headers))).status).toBe(403);
      expect(fetchMock).not.toHaveBeenCalled();
    }
  );

  it('fails closed when no client IP can be resolved', async () => {
    const fetchMock = stubUpstream(upstreamChart(3));

    const res = await GET(
      new Request('https://stackr.ie/api/btc-history', {
        headers: { 'sec-fetch-site': 'same-origin' },
      })
    );

    expect(res.status).toBe(429);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps upstream transport failure to the fixed 502 contract', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('connect ECONNREFUSED');
      })
    );

    const res = await GET(routeRequest());

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'upstream unavailable' });
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('does not forward an upstream HTTP error body', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('internal detail', { status: 500 }))
    );

    const res = await GET(routeRequest());

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'upstream error' });
  });

  it('answers 502 when the upstream payload fails validation', async () => {
    stubUpstream({ values: [{ x: NOW_S, y: 'not-a-number' }] });

    const res = await GET(routeRequest());

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'upstream returned an invalid payload' });
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it.each([
    ['the body is not JSON', new Response('<html>busy</html>', { status: 200 })],
    ['no point has a price', Response.json({ values: [{ x: NOW_S, y: 0 }] })],
  ])('answers 502 when %s', async (_case, upstream) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => upstream)
    );
    expect((await GET(routeRequest())).status).toBe(502);
  });

  describe('edge cache (caches.default, Workers runtime only)', () => {
    // Minimal stand-in for Cloudflare's default zone cache. Node has no
    // `caches` global, so stubbing one exercises the Workers-only path.
    function stubEdgeCache(entries: Map<string, Response> = new Map()) {
      const cache = {
        match: vi.fn(async (request: Request) => entries.get(request.url)),
        put: vi.fn(async (request: Request, response: Response) => {
          entries.set(request.url, response);
        }),
      };
      vi.stubGlobal('caches', { default: cache });
      return cache;
    }

    it('still answers when the cache itself fails', async () => {
      stubUpstream(upstreamChart(3));
      const broken = () => Promise.reject(new Error('cache down'));
      vi.stubGlobal('caches', { default: { match: broken, put: broken } });
      const res = await GET(routeRequest());
      expect(res.status).toBe(200);
      expect(await readSeries(res)).toHaveLength(3);
    });

    it('serves the cached series while the upstream is down', async () => {
      stubUpstream(upstreamChart(3));
      stubEdgeCache();
      expect((await GET(routeRequest())).status).toBe(200);
      stubUpstream({ error: 'down' }, 500);
      const second = await GET(routeRequest());

      expect(second.status).toBe(200);
      expect(await readSeries(second)).toHaveLength(3);
    });

    it('shares one cache entry whatever query string the client adds', async () => {
      stubUpstream(upstreamChart(3));
      stubEdgeCache();
      await GET(routeRequest({}, '?bust=1'));
      stubUpstream({ error: 'down' }, 500);
      const other = await GET(routeRequest({}, '?other=2'));

      expect(other.status).toBe(200);
      expect(await readSeries(other)).toHaveLength(3);
    });

    it('does not cache an invalid payload and recovers on the next valid one', async () => {
      stubUpstream({ status: 'error' });
      stubEdgeCache();
      expect((await GET(routeRequest())).status).toBe(502);
      stubUpstream(upstreamChart(3));
      const next = await GET(routeRequest());
      expect(next.status).toBe(200);
      expect(await readSeries(next)).toHaveLength(3);
    });
  });
});
