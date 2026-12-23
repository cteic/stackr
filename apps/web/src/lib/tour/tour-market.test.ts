import { expect, describe as feature, it as scenario } from 'vitest';

import { bdd } from '../bdd';
import {
  bookFromOrderBook,
  candlesFromPoints,
  historyFromPoints,
  MAX_PRICE_EUR,
  pricesFromQuotes,
  TOUR_BOOK_LEVELS,
} from './tour-market';

const { then, and } = bdd;

function quote(chain: string, fiatPrice: unknown, change24h: unknown = 1, currency = 'eur') {
  return { chain, usdPrice: 1, fiatPrice, currency, change24h, updatedAt: '2026-12-22T00:00:00Z' };
}

feature('Tour market data: price quotes', () => {
  scenario('a good quote becomes integer micro-euro prices', () => {
    const prices = pricesFromQuotes([quote('btc', 90_123.456789, 1.5), quote('stx', 0.5123, -2)]);
    then('both coins are live, with the quote change', () => {
      expect(prices).toEqual({
        btcMicroEur: 90_123_456_789,
        stxMicroEur: 512_300,
        btcChangePercent: 1.5,
        stxChangePercent: -2,
        source: 'live',
      });
    });
  });

  scenario('a failed or invalid lookup falls back to the sample', () => {
    then('nothing, or something that is not a list, gives null', () => {
      expect(pricesFromQuotes(undefined)).toBeNull();
      expect(pricesFromQuotes({ btc: 1 })).toBeNull();
    });
    and('one missing coin gives null rather than a half-live total', () => {
      expect(pricesFromQuotes([quote('btc', 90_000)])).toBeNull();
    });
    and('a zero, negative or non-number price gives null', () => {
      expect(pricesFromQuotes([quote('btc', 0), quote('stx', 0.5)])).toBeNull();
      expect(pricesFromQuotes([quote('btc', -1), quote('stx', 0.5)])).toBeNull();
      expect(pricesFromQuotes([quote('btc', '90000'), quote('stx', 0.5)])).toBeNull();
      expect(pricesFromQuotes([quote('btc', Number.NaN), quote('stx', 0.5)])).toBeNull();
    });
    and('a quote in another currency is not taken for euros', () => {
      expect(pricesFromQuotes([quote('btc', 95_000, 1, 'usd'), quote('stx', 0.5)])).toBeNull();
    });
    and('an absurd price is refused instead of overflowing a total', () => {
      expect(pricesFromQuotes([quote('btc', 1e305), quote('stx', 0.5)])).toBeNull();
      expect(pricesFromQuotes([quote('btc', MAX_PRICE_EUR * 2), quote('stx', 0.5)])).toBeNull();
      expect(pricesFromQuotes([quote('btc', MAX_PRICE_EUR), quote('stx', 0.5)])).not.toBeNull();
    });
    and('a dollar price standing in for a missing euro price is not live', () => {
      const fallback = { ...quote('btc', 97_000), usdPrice: 97_000, fiatPriceMissing: true };
      expect(pricesFromQuotes([fallback, quote('stx', 0.5)])).toBeNull();
    });
    and('a genuine euro price equal to the dollar price stays live', () => {
      const equal = { ...quote('btc', 97_000), usdPrice: 97_000 };
      const prices = pricesFromQuotes([equal, quote('stx', 0.5)]);
      expect(prices?.source).toBe('live');
      expect(prices?.btcMicroEur).toBe(97_000_000_000);
    });
    and('a change the source never sent is not shown as a live 0%', () => {
      const missing = { ...quote('btc', 90_000, 0), change24hMissing: true };
      const prices = pricesFromQuotes([missing, quote('stx', 0.5, -2)]);
      expect(prices?.source).toBe('live');
      expect(prices?.btcMicroEur).toBe(90_000_000_000);
      expect(prices?.btcChangePercent).toBeNull();
      expect(prices?.stxChangePercent).toBe(-2);
    });
    and('a genuine zero change is still live', () => {
      expect(pricesFromQuotes([quote('btc', 90_000, 0), quote('stx', 0.5)])?.btcChangePercent).toBe(
        0
      );
    });
    and('a missing change is invalid too', () => {
      expect(pricesFromQuotes([quote('btc', 90_000, null), quote('stx', 0.5)])).toBeNull();
    });
  });
});

feature('Tour market data: price history', () => {
  const hour = 3_600_000;
  const btc = [0, 1, 2, 3, 4].map((step) => ({ timestamp: step * hour, price: 80_000 + step }));
  const stx = [0, 1, 2, 3, 4].map((step) => ({ timestamp: step * hour + 60_000, price: 0.5 }));

  scenario('two histories are resampled onto shared times', () => {
    const history = historyFromPoints(btc, stx, 3);
    then('both have the requested number of steps, in micro-euros', () => {
      expect(history?.btcMicroEur).toEqual([80_000_000_000, 80_002_000_000, 80_004_000_000]);
      expect(history?.stxMicroEur).toEqual([500_000, 500_000, 500_000]);
    });
  });

  scenario('bad history gives null', () => {
    then('a missing, short, malformed or zero-priced history is refused', () => {
      expect(historyFromPoints(undefined, stx, 3)).toBeNull();
      expect(historyFromPoints(btc.slice(0, 1), stx, 3)).toBeNull();
      expect(historyFromPoints([{ timestamp: 'a', price: 1 }, ...btc], stx, 3)).toBeNull();
      expect(historyFromPoints(btc, [...stx, { timestamp: 9, price: 0 }], 3)).toBeNull();
    });
    and('one absurd point refuses the whole history', () => {
      expect(historyFromPoints([...btc, { timestamp: 5 * hour, price: 1e305 }], stx, 3)).toBeNull();
    });
    and('histories that do not overlap are refused', () => {
      const later = stx.map((point) => ({ ...point, timestamp: point.timestamp + 100 * hour }));
      expect(historyFromPoints(btc, later, 3)).toBeNull();
    });
  });

  scenario('candles group the history into windows', () => {
    const minute = 60_000;
    const points = [
      { timestamp: 0, price: 10 },
      { timestamp: 5 * minute, price: 14 },
      { timestamp: 10 * minute, price: 9 },
      { timestamp: 30 * minute, price: 11 },
      { timestamp: 35 * minute, price: 12 },
    ];
    then('each window opens, closes and spans its own prices', () => {
      expect(candlesFromPoints(points, 30 * minute)).toEqual([
        { open: 10, high: 14, low: 9, close: 9 },
        { open: 11, high: 12, low: 11, close: 12 },
      ]);
    });
    and('invalid points give null', () => {
      expect(candlesFromPoints([{ timestamp: 0, price: -1 }, ...points], 30 * minute)).toBeNull();
      expect(candlesFromPoints(null, 30 * minute)).toBeNull();
    });
  });
});

feature('Tour market data: the live book', () => {
  function side(prices: number[]) {
    let total = 0;
    return prices.map((price) => {
      total += 0.5;
      return { price, amount: 0.5, cumulativeAmount: total };
    });
  }

  scenario('a healthy book becomes cents and sats', () => {
    const book = bookFromOrderBook({
      bids: side([89_990.12, 89_980]),
      asks: side([90_000.6, 90_010]),
      pair: 'BTC/EUR',
    });
    then('the top of book and depth are integers', () => {
      expect(book?.bestBidCents).toBe(8_999_012);
      expect(book?.bestAskCents).toBe(9_000_060);
      expect(book?.bids[1]).toEqual({ priceCents: 8_998_000, cumulativeSats: 100_000_000 });
      expect(book?.source).toBe('live');
    });
    and('only the best levels reach the depth chart', () => {
      const deep = bookFromOrderBook({
        bids: side(Array.from({ length: 25 }, (_, index) => 89_000 - index)),
        asks: side(Array.from({ length: 25 }, (_, index) => 90_000 + index)),
      });
      expect(deep?.bids).toHaveLength(TOUR_BOOK_LEVELS);
    });
  });

  scenario('an empty, malformed or crossed book gives null', () => {
    then('each is refused', () => {
      expect(bookFromOrderBook(null)).toBeNull();
      expect(bookFromOrderBook({ bids: [], asks: side([90_000]) })).toBeNull();
      expect(bookFromOrderBook({ bids: [{ price: 'x' }], asks: side([90_000]) })).toBeNull();
      expect(bookFromOrderBook({ bids: side([90_001]), asks: side([90_000]) })).toBeNull();
    });
    and('an absurd price or size at any level refuses the book', () => {
      expect(bookFromOrderBook({ bids: side([89_000, 1e305]), asks: side([90_000]) })).toBeNull();
      expect(
        bookFromOrderBook({
          bids: [{ price: 89_000, amount: 1, cumulativeAmount: 1e300 }],
          asks: side([90_000]),
        })
      ).toBeNull();
    });
  });
});
