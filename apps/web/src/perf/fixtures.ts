import type { DataPoint } from '@stackr/charts';
import type { OrderBook } from '@stackr/models';
import { serializeOrderBook } from '@stackr/services';

/**
 * Deterministic data for the render-performance stories. Every run of a
 * scenario must render the same input, so nothing here depends on the clock
 * or Math.random.
 */

const HOUR_MS = 3_600_000;
const START_MS = Date.UTC(2026, 10, 1);

/** mulberry32: a small seeded PRNG, so fixtures are identical across runs. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** An hourly random-walk price series, like the 7-day chart on /market. */
export function priceSeries(count: number, seed = 1, startPrice = 50_000): DataPoint[] {
  const random = seededRandom(seed);
  const points: DataPoint[] = [];
  let price = startPrice;
  for (let i = 0; i < count; i++) {
    price *= 1 + (random() - 0.5) * 0.01;
    points.push({ x: START_MS + i * HOUR_MS, y: Math.round(price * 100) / 100 });
  }
  return points;
}

/** A 25-level book per side, the depth the /market page subscribes to. */
export function orderBook(seed: number, levels = 25, midPrice = 50_000): OrderBook {
  const random = seededRandom(seed);
  const mid = midPrice * (0.998 + random() * 0.004);
  const bids: Array<[number, number]> = [];
  const asks: Array<[number, number]> = [];
  for (let i = 0; i < levels; i++) {
    const spread = mid * 0.001 * (i + 1);
    bids.push([
      Math.round((mid - spread) * 100) / 100,
      Math.round((0.1 + random() * 2) * 1e4) / 1e4,
    ]);
    asks.push([
      Math.round((mid + spread) * 100) / 100,
      Math.round((0.1 + random() * 2) * 1e4) / 1e4,
    ]);
  }
  // serializeOrderBook stamps the current time. Pin it so runs match.
  return {
    ...serializeOrderBook(bids, asks, 'BTC/USD'),
    updatedAt: new Date(START_MS).toISOString(),
  };
}

/** `count` consecutive books, as a live feed would deliver them. */
export function orderBookFeed(count: number, levels = 25): OrderBook[] {
  return Array.from({ length: count }, (_, i) => orderBook(i + 1, levels));
}
