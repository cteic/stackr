import { formatHyperliquidPrice } from '@stackr/services';
import { describe, expect, it } from 'vitest';

import {
  formatHyperliquidUsdPrice,
  formatOrderBookSpread,
  orderBookPriceDecimals,
} from './orderbook-format';

function fractionLength(formatted: string): number {
  return formatted.split('.')[1]?.length ?? 0;
}

function displayedNumber(formatted: string): number {
  return Number(formatted.replace(/[$,]/g, ''));
}

describe('formatHyperliquidUsdPrice', () => {
  it('shows 5 significant figures within the perp decimal cap', () => {
    expect(formatHyperliquidUsdPrice(1.2345, 0)).toBe('$1.2345');
    expect(formatHyperliquidUsdPrice(0.12345, 0)).toBe('$0.12345');
  });

  it('allows integer prices and rounds them to 5 significant figures', () => {
    expect(formatHyperliquidUsdPrice(104523.5, 5)).toBe('$104,524');
    expect(formatHyperliquidUsdPrice(99999, 5)).toBe('$99,999');
  });

  it('carries a round-up into the next magnitude without float artefacts', () => {
    expect(formatHyperliquidUsdPrice(0.999995, 0)).toBe('$1.0000');
  });

  it('keeps the significant digits of tiny prices up to the perp decimal cap', () => {
    expect(formatHyperliquidUsdPrice(0.000012, 0)).toBe('$0.000012');
    // A perp carries at most 6 decimals, so 0.0000123 is the order price 0.000012.
    expect(formatHyperliquidUsdPrice(0.0000123, 0)).toBe('$0.000012');
    expect(formatHyperliquidPrice(0.0000123, 0)).toBe('0.000012');
  });

  it('never shows a price that differs from the price an order would carry', () => {
    const cases: [number, number][] = [
      [1.2345, 0],
      [0.12345, 0],
      [0.0000123, 0],
      [104523.5, 5],
      [99999, 5],
      [0.999995, 0],
      [3456.75, 4],
    ];
    for (const [price, szDecimals] of cases) {
      expect(displayedNumber(formatHyperliquidUsdPrice(price, szDecimals))).toBe(
        Number(formatHyperliquidPrice(price, szDecimals))
      );
    }
  });

  it('returns a dash for prices the venue cannot carry', () => {
    expect(formatHyperliquidUsdPrice(0, 0)).toBe('-');
    expect(formatHyperliquidUsdPrice(-1, 0)).toBe('-');
    expect(formatHyperliquidUsdPrice(Number.NaN, 0)).toBe('-');
    expect(formatHyperliquidUsdPrice(Number.POSITIVE_INFINITY, 0)).toBe('-');
  });
});

describe('orderBookPriceDecimals', () => {
  it('gives every row in one book the same decimals so the column aligns', () => {
    const prices = [10.001, 10, 9.9999, 9.9998];
    const decimals = orderBookPriceDecimals(prices, 0);
    const rows = prices.map((price) => formatHyperliquidUsdPrice(price, 0, decimals));

    expect(decimals).toBe(4);
    expect(rows).toEqual(['$10.0010', '$10.0000', '$9.9999', '$9.9998']);
    expect(new Set(rows.map(fractionLength))).toEqual(new Set([4]));
  });

  it('keeps distinct sub-dollar levels distinct at the 5 significant figure tick', () => {
    const prices = [0.2018, 0.2015, 0.2012];
    const decimals = orderBookPriceDecimals(prices, 0);
    expect(prices.map((price) => formatHyperliquidUsdPrice(price, 0, decimals))).toEqual([
      '$0.20180',
      '$0.20150',
      '$0.20120',
    ]);
  });

  it('uses no decimals for a BTC book at 5 significant figures', () => {
    const prices = [104_524, 104_523, 104_521];
    const decimals = orderBookPriceDecimals(prices, 5);
    expect(decimals).toBe(0);
    expect(formatHyperliquidUsdPrice(104_523, 5, decimals)).toBe('$104,523');
  });

  it('ignores rows the venue cannot carry', () => {
    expect(orderBookPriceDecimals([0, Number.NaN, 1.2345], 0)).toBe(4);
    expect(orderBookPriceDecimals([], 0)).toBe(0);
  });
});

describe('formatOrderBookSpread', () => {
  it('formats the spread at the column decimals', () => {
    expect(formatOrderBookSpread(0.2018 - 0.2012, 4)).toBe('$0.0006');
    expect(formatOrderBookSpread(1, 0)).toBe('$1');
    expect(formatOrderBookSpread(0, 4)).toBe('$0.0000');
  });

  it('shows a dash when there is no spread', () => {
    expect(formatOrderBookSpread(null, 4)).toBe('-');
    expect(formatOrderBookSpread(Number.NaN, 4)).toBe('-');
  });
});
