import { environmentManager, QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { queryKeys } from './keys.js';
import { ohlcQueryOptions } from './use-ohlc.js';

const KRAKEN_BODY = {
  error: [],
  result: {
    SOLUSD: [[1734480000, '223.24', '225.89', '204.77', '206.49', '213.78', '254672.37', 38281]],
    last: 1734480000,
  },
};

function stubCandles() {
  let calls = 0;
  const fetchMock = vi.fn(async () => {
    calls += 1;
    const row = [1734480000, '223', '226', '204', String(200 + calls), '213', '254', 38281];
    return Response.json({ error: [], result: { SOLUSD: [row], last: 1734480000 } });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('ohlcQueryOptions', () => {
  afterEach(() => {
    environmentManager.setIsServer(() => true);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('takes its key from the factory', () => {
    expect(ohlcQueryOptions('sol', '1d').queryKey).toEqual(queryKeys.ohlc('sol', '1d'));
  });

  it('reuses candles for a minute, then reads them again', async () => {
    vi.useFakeTimers();
    const fetchMock = stubCandles();
    const client = new QueryClient();
    const close = async () => (await client.fetchQuery(ohlcQueryOptions('sol', '1d')))[0]?.close;

    expect(await close()).toBe(201);
    await vi.advanceTimersByTimeAsync(59_000);
    expect(await close()).toBe(201);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await close()).toBe(202);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('polls every five minutes while a chart is subscribed', async () => {
    // React Query never polls on a server, and Node looks like one.
    environmentManager.setIsServer(() => false);
    vi.useFakeTimers();
    const fetchMock = stubCandles();
    const observer = new QueryObserver(new QueryClient(), ohlcQueryOptions('sol', '1d'));
    const unsubscribe = observer.subscribe(() => undefined);

    await vi.advanceTimersByTimeAsync(1);
    expect(observer.getCurrentResult().data?.[0]?.close).toBe(201);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(observer.getCurrentResult().data?.[0]?.close).toBe(202);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it('retries a server error and gives up at once on a rate limit', async () => {
    vi.useFakeTimers();
    const flaky = vi
      .fn()
      .mockResolvedValueOnce(new Response('busy', { status: 503 }))
      .mockResolvedValueOnce(Response.json(KRAKEN_BODY));
    vi.stubGlobal('fetch', flaky);
    const recovered = new QueryClient().fetchQuery(ohlcQueryOptions('sol', '1d'));
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(recovered).resolves.toHaveLength(1);
    expect(flaky).toHaveBeenCalledTimes(2);

    const limited = vi.fn(async () => new Response('slow down', { status: 429 }));
    vi.stubGlobal('fetch', limited);
    await expect(new QueryClient().fetchQuery(ohlcQueryOptions('sol', '1h'))).rejects.toThrow();
    expect(limited).toHaveBeenCalledTimes(1);
  });

  it('fetches and normalizes candles for the chain and interval', async () => {
    const fetchMock = vi.fn(async (_url: string) => Response.json(KRAKEN_BODY));
    vi.stubGlobal('fetch', fetchMock);
    const client = new QueryClient();

    const candles = await client.fetchQuery({ ...ohlcQueryOptions('sol', '4h'), retry: false });

    expect(fetchMock.mock.calls[0]?.[0]).toContain('pair=SOLUSD&interval=240');
    expect(candles).toEqual([
      {
        time: 1734480000000,
        open: 223.24,
        high: 225.89,
        low: 204.77,
        close: 206.49,
        volume: 254672.37,
      },
    ]);
  });

  it('rejects when the provider reports an error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: ['EQuery:Unknown asset pair'] }))
    );
    const client = new QueryClient();

    await expect(
      client.fetchQuery({ ...ohlcQueryOptions('sol', '1d'), retry: false })
    ).rejects.toThrow('EQuery:Unknown asset pair');
  });
});
