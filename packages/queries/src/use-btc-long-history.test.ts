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

  function stubChart() {
    const nowSeconds = Math.floor(Date.now() / 1000);
    const fetchMock = vi.fn(async () => Response.json({ values: [{ x: nowSeconds, y: 50_000 }] }));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('takes its key from the factory', () => {
    expect(btcLongHistoryQueryOptions().queryKey).toEqual(queryKeys.btcLongHistory());
  });

  it('reuses the series for a day, then reads it again', async () => {
    vi.useFakeTimers();
    const fetchMock = stubChart();
    const client = new QueryClient();

    await client.fetchQuery(btcLongHistoryQueryOptions());
    await vi.advanceTimersByTimeAsync(23 * 3_600_000);
    await client.fetchQuery(btcLongHistoryQueryOptions());
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(2 * 3_600_000);
    await client.fetchQuery(btcLongHistoryQueryOptions());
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
