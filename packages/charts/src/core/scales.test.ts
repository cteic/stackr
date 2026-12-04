import { describe, expect, it } from 'vitest';

import { computeDomain, createLinearScale, holdDomain, niceNumber, niceTicks } from './scales.js';

describe('createLinearScale', () => {
  it('maps domain to range linearly', () => {
    const scale = createLinearScale({ domain: [0, 100], range: [0, 200] });
    expect(scale(0)).toBe(0);
    expect(scale(50)).toBe(100);
    expect(scale(100)).toBe(200);
  });

  it('handles inverted range (for Y axis)', () => {
    const scale = createLinearScale({ domain: [0, 100], range: [200, 0] });
    expect(scale(0)).toBe(200);
    expect(scale(100)).toBe(0);
    expect(scale(50)).toBe(100);
  });

  it('handles zero-span domain', () => {
    const scale = createLinearScale({ domain: [5, 5], range: [0, 100] });
    expect(scale(5)).toBe(0);
  });
});

describe('computeDomain', () => {
  it('returns min/max of values', () => {
    expect(computeDomain([3, 1, 4, 1, 5])).toEqual([1, 5]);
  });

  it('applies padding', () => {
    const [min, max] = computeDomain([0, 100], 0.1);
    expect(min).toBe(-10);
    expect(max).toBe(110);
  });

  it('returns [0, 1] for empty array', () => {
    expect(computeDomain([])).toEqual([0, 1]);
  });
});

describe('niceTicks', () => {
  it('generates tick values', () => {
    const ticks = niceTicks(0, 100, 5);
    expect(ticks.length).toBeGreaterThan(0);
    expect(ticks[0]).toBeLessThanOrEqual(0);
    expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(100);
  });

  it('handles small ranges', () => {
    const ticks = niceTicks(0.1, 0.5, 5);
    expect(ticks.length).toBeGreaterThan(0);
  });
});

describe('niceNumber', () => {
  it('rounds to nice values', () => {
    expect(niceNumber(11, true)).toBe(10);
    expect(niceNumber(35, true)).toBe(50);
    expect(niceNumber(75, true)).toBe(100);
  });
});

describe('holdDomain', () => {
  it('pads the first domain it sees', () => {
    expect(holdDomain(null, [100, 200])).toEqual([90, 210]);
  });

  it('keeps the held domain while new data fits and fills most of it', () => {
    const held: [number, number] = [90, 210];
    expect(holdDomain(held, [101, 199])).toBe(held);
    expect(holdDomain(held, [95, 205])).toBe(held);
  });

  it('refits when the data escapes the held domain', () => {
    expect(holdDomain([90, 210], [100, 220])).toEqual([88, 232]);
  });

  it('refits when the data shrinks below the minimum fill', () => {
    // span 30 of a held span 120 is 25%, under the default 60%
    expect(holdDomain([90, 210], [140, 170])).toEqual([137, 173]);
  });

  it('pins the lower bound when anchored', () => {
    expect(holdDomain(null, [0, 50], { anchorMin: true })).toEqual([0, 55]);
    const held: [number, number] = [0, 55];
    expect(holdDomain(held, [0, 48], { anchorMin: true })).toBe(held);
    expect(holdDomain(held, [0, 60], { anchorMin: true })).toEqual([0, 66]);
  });

  it('settles when a one-price order book repeats', () => {
    const held = holdDomain(null, [5, 5], { padding: 0.05 });
    expect(held).toEqual([4.95, 5.05]);
    expect(holdDomain(held, [5, 5], { padding: 0.05 })).toBe(held);
    expect(holdDomain(held, [6, 6], { padding: 0.05 })).toEqual([5.95, 6.05]);
  });
});
