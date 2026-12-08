import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  fetchStockPriceHistory,
  fetchStockQuote,
  fetchStockQuotes,
  parseDailyCloses,
  searchStocks,
} from './stocks';

const SERIES = {
  '2026-05-21': {
    '1. open': '190.0',
    '2. high': '192.0',
    '3. low': '189.0',
    '4. close': '191.5',
    '5. volume': '100',
  },
  '2026-05-20': {
    '1. open': '188.0',
    '2. high': '189.5',
    '3. low': '187.0',
    '4. close': '189.0',
    '5. volume': '120',
  },
  '2026-05-19': {
    '1. open': '185.0',
    '2. high': '187.0',
    '3. low': '184.0',
    '4. close': '186.5',
    '5. volume': '90',
  },
};

describe('parseDailyCloses', () => {
  it('returns ascending close-price points', () => {
    expect(parseDailyCloses(SERIES, 30)).toEqual([
      { timestamp: new Date('2026-05-19').getTime(), price: 186.5 },
      { timestamp: new Date('2026-05-20').getTime(), price: 189.0 },
      { timestamp: new Date('2026-05-21').getTime(), price: 191.5 },
    ]);
  });

  it('keeps only the most recent `days` points', () => {
    expect(parseDailyCloses(SERIES, 2).map((point) => point.price)).toEqual([189.0, 191.5]);
  });

  it('returns an empty array when the series is missing', () => {
    expect(parseDailyCloses(undefined, 30)).toEqual([]);
  });
});

describe('fetchStockQuote', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubQuoteResponse(body: unknown) {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(Response.json(body)))
    );
  }

  it('returns the quoted price', async () => {
    stubQuoteResponse({
      'Global Quote': {
        '01. symbol': 'AAPL',
        '05. price': '191.50',
        '09. change': '1.25',
        '10. change percent': '0.66%',
      },
    });

    await expect(fetchStockQuote('AAPL')).resolves.toEqual({
      symbol: 'AAPL',
      price: 191.5,
      change: 1.25,
      changePercent: 0.66,
    });
  });

  it('rejects a rate-limit reply instead of pricing the stock at 0', async () => {
    stubQuoteResponse({
      Information:
        'Thank you for using Alpha Vantage! Please consider spreading out your requests.',
    });

    await expect(fetchStockQuote('AAPL')).rejects.toThrow('no quote for AAPL');
  });

  it('rejects an empty quote for an unknown symbol', async () => {
    stubQuoteResponse({ 'Global Quote': {} });

    await expect(fetchStockQuote('NOPE')).rejects.toThrow('no quote for NOPE');
  });

  it('leaves a rate-limited symbol out of a batch', async () => {
    stubQuoteResponse({ Note: 'API rate limit reached.' });

    await expect(fetchStockQuotes(['AAPL', 'MSFT'])).resolves.toEqual([]);
  });
});

describe('stock adapter HTTP failures and sparse replies', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubResponse(response: Response) {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(response))
    );
  }

  it('fills missing quote fields with the requested symbol and zero change', async () => {
    stubResponse(Response.json({ 'Global Quote': { '05. price': '10' } }));

    await expect(fetchStockQuote('XYZ')).resolves.toEqual({
      symbol: 'XYZ',
      price: 10,
      change: 0,
      changePercent: 0,
    });
  });

  it('rejects a quote when the API answers with an error status', async () => {
    stubResponse(new Response('', { status: 500 }));

    await expect(fetchStockQuote('AAPL')).rejects.toThrow('Alpha Vantage API error: 500');
  });

  it('maps search matches to domain results and defaults missing fields', async () => {
    stubResponse(
      Response.json({
        bestMatches: [
          {
            '1. symbol': 'AAPL',
            '2. name': 'Apple Inc',
            '3. type': 'Equity',
            '4. region': 'United States',
            '8. currency': 'USD',
          },
          { '1. symbol': 'APLE' },
        ],
      })
    );

    await expect(searchStocks('apple')).resolves.toEqual([
      {
        symbol: 'AAPL',
        name: 'Apple Inc',
        type: 'Equity',
        region: 'United States',
        currency: 'USD',
      },
      { symbol: 'APLE', name: '', type: '', region: '', currency: 'USD' },
    ]);
  });

  it('returns no search results when the reply has no matches', async () => {
    stubResponse(Response.json({}));

    await expect(searchStocks('zzz')).resolves.toEqual([]);
  });

  it('rejects a search when the API answers with an error status', async () => {
    stubResponse(new Response('', { status: 503 }));

    await expect(searchStocks('apple')).rejects.toThrow('Alpha Vantage API error: 503');
  });

  it('returns daily closes for a price history', async () => {
    stubResponse(Response.json({ 'Time Series (Daily)': SERIES }));

    const points = await fetchStockPriceHistory('AAPL', 365);

    expect(points.map((point) => point.price)).toEqual([186.5, 189.0, 191.5]);
  });

  it('drops days without a close price', async () => {
    stubResponse(Response.json({ 'Time Series (Daily)': { '2026-05-21': { '1. open': '1' } } }));

    await expect(fetchStockPriceHistory('AAPL', 30)).resolves.toEqual([]);
  });

  it('surfaces the rate-limit note when no series comes back', async () => {
    stubResponse(Response.json({ Note: 'API rate limit reached.' }));

    await expect(fetchStockPriceHistory('AAPL', 30)).rejects.toThrow(
      'Alpha Vantage: API rate limit reached.'
    );
  });

  it('surfaces the information message when no series comes back', async () => {
    stubResponse(Response.json({ Information: 'Premium endpoint.' }));

    await expect(fetchStockPriceHistory('AAPL', 30)).rejects.toThrow(
      'Alpha Vantage: Premium endpoint.'
    );
  });

  it('surfaces the error message when no series comes back', async () => {
    stubResponse(Response.json({ 'Error Message': 'Invalid API call.' }));

    await expect(fetchStockPriceHistory('NOPE', 30)).rejects.toThrow(
      'Alpha Vantage: Invalid API call.'
    );
  });

  it('falls back to a generic reason when the reply explains nothing', async () => {
    stubResponse(Response.json({}));

    await expect(fetchStockPriceHistory('NOPE', 30)).rejects.toThrow(
      'Alpha Vantage: no daily data'
    );
  });

  it('rejects a price history when the API answers with an error status', async () => {
    stubResponse(new Response('', { status: 429 }));

    await expect(fetchStockPriceHistory('AAPL', 30)).rejects.toThrow(
      'Alpha Vantage API error: 429'
    );
  });
});
