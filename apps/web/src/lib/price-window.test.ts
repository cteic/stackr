import { describe, expect, it } from 'vitest';

import {
  bitcoinSeries,
  chartLabel,
  closeLagDays,
  comparisons,
  formatDay,
  formatYear,
  halvings,
  priceWindow,
  STALE_CLOSE_DAYS,
} from './price-window';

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

it('labels price and model separately and starts markers at the first halving', () => {
  const prices = [1, 2].map((date) => ({ x: Date.UTC(2025, 0, date), y: date * 50000 }));
  const series = bitcoinSeries(prices);
  expect(series.find((line) => line.key === 'price')).toMatchObject({ label: 'BTC', data: prices });
  expect(series.find((line) => line.key === 'model')?.label).toBe('S/F');
  expect(halvings[0]).toMatchObject({ label: 'Halving' });
  expect(halvings.map(({ x }) => formatYear(x)).slice(0, 4)).toEqual([
    '2012',
    '2016',
    '2020',
    '2024',
  ]);
});

it('formats both parts of the date in UTC across the year boundary', () => {
  const instant = Date.parse('2026-01-01T00:15:00+01:00');
  expect(formatDay(instant)).toBe('31 Dec');
  expect(formatYear(instant)).toBe('2025');
});

describe('closeLagDays', () => {
  const now = Date.UTC(2026, 11, 19, 15, 30);

  it('counts whole UTC days from the last close to today', () => {
    expect(closeLagDays(Date.UTC(2026, 11, 9), now)).toBe(10);
  });

  it('treats a close from earlier today or yesterday as current', () => {
    expect(closeLagDays(Date.UTC(2026, 11, 19), now)).toBe(0);
    expect(closeLagDays(Date.UTC(2026, 11, 18), now)).toBeLessThan(STALE_CLOSE_DAYS);
  });

  it('never reports a negative lag for a close stamped after now', () => {
    expect(closeLagDays(Date.UTC(2026, 11, 20), now)).toBe(0);
  });
});
