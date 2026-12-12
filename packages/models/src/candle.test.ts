import { describe, expect, it } from 'vitest';

import { CandleIntervalSchema, CandleSchema } from './candle.js';

describe('CandleSchema', () => {
  it('accepts a candle with volume', () => {
    const candle = { time: 1_734_480_000_000, open: 1, high: 3, low: 0.5, close: 2, volume: 10 };

    expect(CandleSchema.parse(candle)).toEqual(candle);
  });

  it('accepts a candle without volume', () => {
    const candle = { time: 1_734_480_000_000, open: 1, high: 3, low: 0.5, close: 2 };

    expect(CandleSchema.parse(candle)).toEqual(candle);
  });

  it('rejects a candle whose price is not a number', () => {
    const candle = { time: 1_734_480_000_000, open: '1', high: 3, low: 0.5, close: 2 };

    expect(CandleSchema.safeParse(candle).success).toBe(false);
  });
});

describe('CandleIntervalSchema', () => {
  it.each(['15m', '1h', '4h', '1d', '1w'])('accepts the %s interval', (interval) => {
    expect(CandleIntervalSchema.parse(interval)).toBe(interval);
  });

  it('rejects an interval the app does not chart', () => {
    expect(CandleIntervalSchema.safeParse('5m').success).toBe(false);
  });
});
