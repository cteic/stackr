import { describe, expect, it } from 'vitest';

import { formatPerpUsdPrice, perpUsdPriceDecimals } from './orderbook-format';

describe('perpUsdPriceDecimals', () => {
  it('uses 2 decimals for $100+ markets and more precision below $100', () => {
    expect(perpUsdPriceDecimals(84_210.5)).toBe(2);
    expect(perpUsdPriceDecimals(142.35)).toBe(2);
    expect(perpUsdPriceDecimals(18.425)).toBe(3);
    expect(perpUsdPriceDecimals(0.2015)).toBe(4);
    expect(perpUsdPriceDecimals(0.004512)).toBe(6);
  });
});

describe('formatPerpUsdPrice', () => {
  it('preserves distinct L2 price levels and spread for sub-$1 markets like STX', () => {
    const ask = formatPerpUsdPrice(0.2018);
    const bid = formatPerpUsdPrice(0.2012);
    const spread = formatPerpUsdPrice(0.0006, 0.2012);

    expect(ask).toBe('$0.2018');
    expect(bid).toBe('$0.2012');
    expect(ask).not.toBe(bid);
    expect(spread).toBe('$0.0006');
  });

  it('formats mid-priced markets like HYPE and SUI with 3 decimals', () => {
    expect(formatPerpUsdPrice(18.425)).toBe('$18.425');
    expect(formatPerpUsdPrice(2.341)).toBe('$2.341');
    expect(formatPerpUsdPrice(0.005, 18.425)).toBe('$0.005');
  });

  it('expands precision when a tight positive spread would round to zero', () => {
    expect(formatPerpUsdPrice(0.0004, 2.341)).toBe('$0.0004');
  });

  it('keeps standard 2-decimal USD formatting for BTC/ETH/SOL', () => {
    expect(formatPerpUsdPrice(84_210.5)).toBe('$84,210.50');
    expect(formatPerpUsdPrice(1.5, 84_210.5)).toBe('$1.50');
  });

  it('handles zero and non-finite inputs safely', () => {
    expect(formatPerpUsdPrice(0)).toBe('$0.00');
    expect(formatPerpUsdPrice(Number.NaN)).toBe('$0.00');
    expect(formatPerpUsdPrice(Number.POSITIVE_INFINITY)).toBe('$0.00');
  });
});
