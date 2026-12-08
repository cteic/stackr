import { describe, expect, it } from 'vitest';

import { calculatePriceStudies } from './price-studies.js';

function points(count: number, price: (index: number) => number) {
  return Array.from({ length: count }, (_, x) => ({ x, y: price(x) }));
}

const all = { bollinger: true, ema: true, rsi: true };

describe('calculatePriceStudies', () => {
  it('starts each indicator only after its warm-up, without moving the sample timestamps', () => {
    const data = points(22, (index) => index + 1);
    const result = calculatePriceStudies(data, all);
    expect(result.bollinger?.[0]).toMatchObject({ x: 19, middle: 10.5 });
    expect(result.bollinger?.[0]?.upper).toBeCloseTo(10.5 + 2 * Math.sqrt(33.25));
    expect(result.bollinger?.[0]?.lower).toBeCloseTo(10.5 - 2 * Math.sqrt(33.25));
    expect(result.ema?.slice(0, 2)).toEqual([
      { x: 19, y: 10.5 },
      { x: 20, y: 11.5 },
    ]);
    expect(result.rsi?.[0]).toEqual({ x: 14, y: 100 });
  });

  it('plots flat history as neutral RSI and zero-width bands', () => {
    const result = calculatePriceStudies(
      points(21, () => 10),
      all
    );
    expect(result.rsi?.at(-1)?.y).toBe(50);
    expect(result.bollinger?.at(-1)).toEqual({ x: 20, lower: 10, middle: 10, upper: 10 });
  });

  it('only calculates enabled indicators and handles short history', () => {
    expect(
      calculatePriceStudies(
        points(13, (index) => index),
        all
      )
    ).toEqual({ bollinger: [], ema: [], rsi: [] });
    expect(
      calculatePriceStudies(
        points(21, (index) => 40 - index),
        { ...all, bollinger: false, ema: false }
      )
    ).toEqual({
      rsi: points(7, () => 0).map(({ x, y }) => ({ x: x + 14, y })),
    });
  });
});
