import { describe, expect, it } from 'vitest';

import { chartLabel, comparisons, priceWindow } from './price-window';

const day = 86_400_000;
const full = [1, 21, 22, 111].map((x) => ({ x: x * day, y: x }));
describe('price comparison windows', () => {
  it('includes both boundaries and restores the earliest price for All', () => {
    const range = priceWindow([...full, { x: 112 * day, y: 0 }], 90);
    expect(range.prices).toEqual(full.slice(1));
    expect(priceWindow(full, 0).prices).toEqual(full);
    const { overlays, missing } = comparisons(range, [
      { coin: 'eth', loading: false, points: [...full, { x: 112 * day, y: 5 }] },
      {
        coin: 'stx',
        loading: false,
        points: [
          { x: 22 * day, y: -1 },
          { x: 23 * day, y: 1 },
        ],
      },
      { coin: 'sol', loading: true, points: [] },
    ]);
    expect(overlays.map(({ data }) => data)).toEqual([full.slice(1)]);
    expect(chartLabel(overlays)).toBe('Bitcoin price against the stock-to-flow model, ETH');
    expect(missing).toEqual(['stx']);
  });
  it('does not report missing comparisons until Bitcoin provides a usable interval', () => {
    expect(
      comparisons(priceWindow(full.slice(0, 1), 90), [
        { coin: 'eth', loading: false, points: full },
      ])
    ).toEqual({ overlays: [], missing: [] });
  });
});
