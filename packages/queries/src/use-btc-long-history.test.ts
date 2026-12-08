import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { queryKeys } from './keys.js';
import { retryRemoteRead } from './retry.js';
import { btcLongHistoryQueryOptions } from './use-btc-long-history.js';

const DAY_S = 86_400;

describe('btcLongHistoryQueryOptions', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('takes its key from the factory', () => {
    expect(btcLongHistoryQueryOptions().queryKey).toEqual(queryKeys.btcLongHistory());
  });

  it('trusts the series for a day and does not poll', () => {
    const options = btcLongHistoryQueryOptions();

    expect(options.staleTime).toBe(86_400_000);
    expect(options.gcTime).toBe(86_400_000);
    expect(options.refetchInterval).toBeUndefined();
    expect(options.retry).toBe(retryRemoteRead);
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
