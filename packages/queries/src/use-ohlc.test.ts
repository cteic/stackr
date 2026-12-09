import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { queryKeys } from './keys.js';
import { retryRemoteRead } from './retry.js';
import { ohlcQueryOptions } from './use-ohlc.js';

const KRAKEN_BODY = {
  error: [],
  result: {
    SOLUSD: [[1734480000, '223.24', '225.89', '204.77', '206.49', '213.78', '254672.37', 38281]],
    last: 1734480000,
  },
};

describe('ohlcQueryOptions', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('takes its key from the factory', () => {
    expect(ohlcQueryOptions('sol', '1d').queryKey).toEqual(queryKeys.ohlc('sol', '1d'));
  });

  it('uses the shared retry policy and the price-history cadence', () => {
    const options = ohlcQueryOptions('sol', '1d');

    expect(options.retry).toBe(retryRemoteRead);
    expect(options.staleTime).toBe(60_000);
    expect(options.refetchInterval).toBe(300_000);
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
