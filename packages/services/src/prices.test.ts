import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  fetchPriceHistory,
  fetchPrices,
  normalizeCoinGeckoPrices,
  normalizeMarketChart,
} from './prices';

const NOW = '2026-06-10T00:00:00.000Z';

describe('normalizeCoinGeckoPrices', () => {
  it('maps the id-keyed CoinGecko map onto per-chain Price objects', () => {
    const data = {
      bitcoin: { usd: 65000, eur: 60000, usd_24h_change: 1.5 },
      ethereum: { usd: 3500, eur: 3200, usd_24h_change: -2.1 },
    };

    expect(normalizeCoinGeckoPrices(data, ['btc', 'eth'], 'eur', NOW)).toEqual([
      {
        chain: 'btc',
        usdPrice: 65000,
        fiatPrice: 60000,
        currency: 'eur',
        change24h: 1.5,
        updatedAt: NOW,
      },
      {
        chain: 'eth',
        usdPrice: 3500,
        fiatPrice: 3200,
        currency: 'eur',
        change24h: -2.1,
        updatedAt: NOW,
      },
    ]);
  });

  it('falls back to usd when the requested currency is absent on an entry', () => {
    const data = { solana: { usd: 150, usd_24h_change: 0 } };

    const [price] = normalizeCoinGeckoPrices(data, ['sol'], 'gbp', NOW);

    expect(price).toMatchObject({ chain: 'sol', usdPrice: 150, fiatPrice: 150, currency: 'gbp' });
  });

  it('marks a usd stand-in for a missing fiat price, and keeps a real equal price unmarked', () => {
    const data = {
      solana: { usd: 150, usd_24h_change: 0 },
      sui: { usd: 2, gbp: 2, usd_24h_change: 0 },
    };

    const [sol, sui] = normalizeCoinGeckoPrices(data, ['sol', 'sui'], 'gbp', NOW);

    expect(sol?.fiatPriceMissing).toBe(true);
    expect(sui).toMatchObject({ usdPrice: 2, fiatPrice: 2 });
    expect(sui?.fiatPriceMissing).toBeUndefined();
  });

  it('never marks a usd request, whose fiat price is the usd price', () => {
    const [price] = normalizeCoinGeckoPrices({ bitcoin: { usd: 97_000 } }, ['btc'], 'usd', NOW);

    expect(price?.fiatPriceMissing).toBeUndefined();
  });

  it('degrades a missing chain to zeros rather than throwing', () => {
    const [price] = normalizeCoinGeckoPrices({}, ['btc'], 'usd', NOW);

    expect(price).toMatchObject({ chain: 'btc', usdPrice: 0, fiatPrice: 0, change24h: 0 });
  });

  it('uses the change in the requested currency when CoinGecko sends it', () => {
    const data = {
      bitcoin: { usd: 97_000, eur: 90_000, usd_24h_change: 1.18, eur_24h_change: 1.3 },
    };

    const [price] = normalizeCoinGeckoPrices(data, ['btc'], 'eur', NOW);

    expect(price?.change24h).toBe(1.3);
    expect(price?.change24hMissing).toBeUndefined();
  });

  it('falls back to the usd change when the requested currency has none', () => {
    const data = { bitcoin: { usd: 97_000, eur: 90_000, usd_24h_change: 1.18 } };

    const [price] = normalizeCoinGeckoPrices(data, ['btc'], 'eur', NOW);

    expect(price?.change24h).toBe(1.18);
  });

  it('marks a missing change, and keeps a genuine zero change unmarked', () => {
    const data = {
      bitcoin: { usd: 97_000, eur: 90_000 },
      blockstack: { usd: 0.5, eur: 0.46, eur_24h_change: 0 },
    };

    const [btc, stx] = normalizeCoinGeckoPrices(data, ['btc', 'stx'], 'eur', NOW);

    expect(btc).toMatchObject({ change24h: 0, change24hMissing: true });
    expect(stx?.change24h).toBe(0);
    expect(stx?.change24hMissing).toBeUndefined();
  });
});

describe('normalizeMarketChart', () => {
  it('flattens [timestamp, price] tuples into PriceHistoryPoint objects', () => {
    const data = { prices: [[1, 10] as [number, number], [2, 20] as [number, number]] };

    expect(normalizeMarketChart(data)).toEqual([
      { timestamp: 1, price: 10 },
      { timestamp: 2, price: 20 },
    ]);
  });
});

describe('CoinGecko fetches', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubResponse(response: Response) {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(response))
    );
  }

  it('returns a price per requested chain', async () => {
    stubResponse(Response.json({ bitcoin: { usd: 65_000, usd_24h_change: 1 } }));

    const [price] = await fetchPrices(['btc']);

    expect(price).toMatchObject({ chain: 'btc', usdPrice: 65_000, fiatPrice: 65_000 });
  });

  it('asks for the price and the 24h change in the requested currency', async () => {
    const fetchMock = vi.fn((_url: string) =>
      Promise.resolve(Response.json({ bitcoin: { usd: 97_000, eur: 90_000, eur_24h_change: 1.3 } }))
    );
    vi.stubGlobal('fetch', fetchMock);

    const [price] = await fetchPrices(['btc'], 'eur');

    const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(url.searchParams.get('vs_currencies')).toBe('eur,usd');
    expect(url.searchParams.get('include_24hr_change')).toBe('true');
    expect(price?.change24h).toBe(1.3);
  });

  it('rejects prices when CoinGecko answers with an error status', async () => {
    stubResponse(new Response('', { status: 429 }));

    await expect(fetchPrices(['btc'])).rejects.toThrow('CoinGecko API error: 429');
  });

  it('returns the market chart as history points', async () => {
    stubResponse(Response.json({ prices: [[1_700_000_000_000, 65_000]] }));

    await expect(fetchPriceHistory('btc')).resolves.toEqual([
      { timestamp: 1_700_000_000_000, price: 65_000 },
    ]);
  });

  it('rejects history when CoinGecko answers with an error status', async () => {
    stubResponse(new Response('', { status: 500 }));

    await expect(fetchPriceHistory('eth', 30, 'eur')).rejects.toThrow('CoinGecko API error: 500');
  });
});
