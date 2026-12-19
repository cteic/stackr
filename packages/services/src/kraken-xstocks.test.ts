import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  fetchKrakenTokenizedPriceHistory,
  isKrakenTokenizedSymbol,
  parseKrakenTokenizedTickers,
  resolveKrakenTokenizedAsset,
  searchKrakenTokenizedAssets,
} from './kraken-xstocks.js';

describe('kraken-xstocks catalog and search', () => {
  it('finds Vanguard Total World (VTx) when searching for "vanguard all world" or "vwce"', () => {
    const byName = searchKrakenTokenizedAssets('vanguard all world');
    expect(byName.map((r) => r.symbol)).toContain('VTx');
    expect(byName[0]?.region).toBe('Kraken xStock');

    const byUcitsAlias = searchKrakenTokenizedAssets('vwce');
    expect(byUcitsAlias.map((r) => r.symbol)).toEqual(['VTx']);
  });

  it('recognizes curated and arbitrary Kraken xStock tickers while ignoring traditional tickers', () => {
    expect(isKrakenTokenizedSymbol('VTx')).toBe(true);
    expect(isKrakenTokenizedSymbol('vtx')).toBe(true);
    expect(isKrakenTokenizedSymbol('MSTRx')).toBe(true);
    expect(isKrakenTokenizedSymbol('AAPL')).toBe(false);
    expect(isKrakenTokenizedSymbol('SPYX')).toBe(false);
    expect(isKrakenTokenizedSymbol('VWCE.DE')).toBe(false);
    expect(resolveKrakenTokenizedAsset('MSTRx')?.wsPair).toBe('MSTRx/USD');
  });
});

describe('parseKrakenTokenizedTickers', () => {
  it('parses active tickers with open > 0 and guards zero-open low-turnover pairs', () => {
    const quotes = parseKrakenTokenizedTickers(
      {
        error: [],
        result: {
          SPYxUSD: {
            a: ['701.09', '8', '8.000'],
            b: ['701.08', '8', '8.000'],
            c: ['700.91', '0.004'],
            o: '700.00',
          },
          VTxUSD: {
            a: ['146.22', '1', '1.000'],
            b: ['146.21', '1', '1.000'],
            c: ['147.72', '5.92'],
            o: '0.00',
          },
        },
      },
      ['SPYx', 'VTx']
    );

    expect(quotes).toHaveLength(2);
    expect(quotes[0]).toMatchObject({
      symbol: 'SPYx',
      price: 700.91,
      change: 0.91,
      changePercent: 0.13,
    });
    expect(quotes[1]).toMatchObject({ symbol: 'VTx', price: 147.72, change: 0, changePercent: 0 });
  });

  it('falls back to bid/ask midpoint when last trade is zero', () => {
    const quotes = parseKrakenTokenizedTickers(
      {
        error: [],
        result: {
          VTxUSD: {
            a: ['146.30', '1', '1.000'],
            b: ['146.10', '1', '1.000'],
            c: ['0.00', '0'],
            o: '0.00',
          },
        },
      },
      ['VTx']
    );

    expect(quotes[0]?.price).toBeCloseTo(146.2, 4);
  });

  it('keeps the quotes Kraken found when one pair in the batch is unknown', () => {
    const error = ['EQuery:Unknown asset pair'];
    const quotes = parseKrakenTokenizedTickers(
      { error, result: { SPYxUSD: { c: ['691.30', '0.13'], o: '700.49' } } },
      ['SPYx', 'NOPEx']
    );
    expect(quotes.map(({ symbol, price }) => [symbol, price])).toEqual([['SPYx', 691.3]]);
    expect(() => parseKrakenTokenizedTickers({ error }, ['NOPEx'])).toThrow('Unknown asset pair');
  });
});

describe('fetchKrakenTokenizedPriceHistory', () => {
  const now = Date.parse('2026-12-17T12:00:00Z');
  const hour = 3_600_000;

  function mockCandles(...hoursAgo: number[]) {
    vi.spyOn(Date, 'now').mockReturnValue(now);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          error: [],
          result: {
            VTxUSD: hoursAgo.map((hours, index) => {
              const price = String(140 + index);
              return [(now - hours * hour) / 1000, price, price, price, price, price, '1', 1];
            }),
          },
        })
      )
    );
  }

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('returns no points when every candle is outside the 24-hour window', async () => {
    mockCandles(36, 25);
    await expect(fetchKrakenTokenizedPriceHistory('VTx', 1)).resolves.toEqual([]);
  });

  it('keeps a single candle inside the window without backfilling older data', async () => {
    mockCandles(36, 25, 2);
    await expect(fetchKrakenTokenizedPriceHistory('VTx', 1)).resolves.toEqual([
      { timestamp: now - 2 * hour, price: 142 },
    ]);
  });

  it('applies the selected 7-day range and keeps its exact lower boundary', async () => {
    mockCandles(169, 168, 2, -1);
    await expect(fetchKrakenTokenizedPriceHistory('VTx', 7)).resolves.toEqual([
      { timestamp: now - 168 * hour, price: 141 },
      { timestamp: now - 2 * hour, price: 142 },
    ]);
  });
});
