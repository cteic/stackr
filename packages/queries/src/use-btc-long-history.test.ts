import { environmentManager, QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { queryKeys } from './keys.js';
import { btcLongHistoryQueryOptions } from './use-btc-long-history.js';

const DAY_S = 86_400;

describe('btcLongHistoryQueryOptions', () => {
  afterEach(() => {
    environmentManager.setIsServer(() => true);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /**
   * Answer the blockchain.info chart with a price that rises on every read,
   * and the Kraken daily top-up with no candles. Returns the chart mock only.
   */
  function stubChart() {
    const nowSeconds = Math.floor(Date.now() / 1000);
    let calls = 0;
    const fetchMock = vi.fn(async () => {
      calls += 1;
      return Response.json({ values: [{ x: nowSeconds, y: 50_000 + calls }] });
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.startsWith('https://api.kraken.com/')
          ? Response.json({ error: [], result: { XXBTZUSD: [], last: 0 } })
          : fetchMock()
      )
    );
    return fetchMock;
  }

  it('takes its key from the factory', () => {
    expect(btcLongHistoryQueryOptions().queryKey).toEqual(queryKeys.btcLongHistory());
  });

  it('reuses the series for a day, then reads it again', async () => {
    vi.useFakeTimers();
    const fetchMock = stubChart();
    const client = new QueryClient();

    const price = async () => (await client.fetchQuery(btcLongHistoryQueryOptions()))[0]?.price;
    expect(await price()).toBe(50_001);
    await vi.advanceTimersByTimeAsync(23 * 3_600_000);
    expect(await price()).toBe(50_001);
    await vi.advanceTimersByTimeAsync(2 * 3_600_000);
    expect(await price()).toBe(50_002);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not poll while a chart is subscribed', async () => {
    // React Query never polls on a server, and Node looks like one.
    environmentManager.setIsServer(() => false);
    vi.useFakeTimers();
    const fetchMock = stubChart();
    const observer = new QueryObserver(new QueryClient(), btcLongHistoryQueryOptions());
    const unsubscribe = observer.subscribe(() => undefined);

    await vi.advanceTimersByTimeAsync(6 * 3_600_000);
    expect(observer.getCurrentResult().data?.[0]?.price).toBe(50_001);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('gives up at once on a rate limit', async () => {
    const limited = vi.fn(async () => new Response('slow down', { status: 429 }));
    vi.stubGlobal('fetch', limited);

    await expect(new QueryClient().fetchQuery(btcLongHistoryQueryOptions())).rejects.toThrow();
    expect(limited).toHaveBeenCalledTimes(1);
  });

  it('fetches the series, dropping days with no price', async () => {
    const nowSeconds = Math.floor(Date.now() / 1000);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          values: [
            { x: nowSeconds - 2 * DAY_S, y: 0 },
            { x: nowSeconds - DAY_S, y: 50_000 },
            { x: nowSeconds, y: 51_000 },
          ],
        })
      )
    );
    const client = new QueryClient();

    const points = await client.fetchQuery({ ...btcLongHistoryQueryOptions(), retry: false });

    expect(points.map((point) => point.price)).toEqual([50_000, 51_000]);
  });
});
