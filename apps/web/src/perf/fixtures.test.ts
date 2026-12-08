import { describe, expect, it } from 'vitest';

import { orderBookFeed, priceSeries, seededRandom } from './fixtures';

describe('perf fixtures', () => {
  it('produce identical data for the same seed', () => {
    expect(priceSeries(50, 7)).toEqual(priceSeries(50, 7));
    expect(orderBookFeed(3)).toEqual(orderBookFeed(3));
  });

  it('produce different data for different seeds', () => {
    expect(seededRandom(1)()).not.toBe(seededRandom(2)());
  });

  it('build hourly points and full ladders', () => {
    const series = priceSeries(168);
    expect(series).toHaveLength(168);
    expect(series[1].x - series[0].x).toBe(3_600_000);

    const [book] = orderBookFeed(1);
    expect(book.bids).toHaveLength(25);
    expect(book.asks).toHaveLength(25);
    expect(book.bids[0].price).toBeLessThan(book.asks[0].price);
  });
});
