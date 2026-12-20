import { BITCOIN_ERA_STARTS, PLANB_2019_MODEL, type DataPoint } from '@cteic/charts/core';
import { stockToFlowSeries, type ChartSeries } from '@cteic/charts/react';

export const coins: Coin[] = ['stx', 'eth', 'sol'];
export type Coin = 'stx' | 'eth' | 'sol';
export const colors: Record<Coin, string> = {
  stx: 'var(--color-chain-stx)',
  eth: 'var(--color-chain-eth)',
  sol: 'var(--color-success)',
};

export function priceWindow(history: DataPoint[], days: number) {
  const full = history.filter(
    (point) => point.y > 0 && Number.isFinite(point.y) && Number.isFinite(point.x)
  );
  const last = full.at(-1);
  const end = last?.x ?? 0;
  const start = days === 0 ? 0 : end - days * 86_400_000;
  return { prices: full.filter((point) => point.x >= start), last, start, end };
}

interface ComparisonFeed {
  coin: Coin;
  points: DataPoint[];
  loading: boolean;
}

export function comparisons(window: ReturnType<typeof priceWindow>, feeds: ComparisonFeed[]) {
  const overlays: ChartSeries[] = [];
  const missing: Coin[] = [];
  for (const { coin, points, loading } of feeds) {
    if (window.prices.length < 2) break;
    const data = points.filter(
      ({ x, y }) => x >= window.start && x <= window.end && y > 0 && Number.isFinite(y)
    );
    if (data.length >= 2) {
      overlays.push({ key: coin, label: coin.toUpperCase(), data, color: colors[coin] });
    } else if (!loading) {
      missing.push(coin);
    }
  }
  return { overlays, missing };
}

export function chartLabel(overlays: ChartSeries[]) {
  return [
    'Bitcoin price against the stock-to-flow model',
    ...overlays.map((line) => line.label),
  ].join(', ');
}

const year = new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone: 'UTC' });

const day = new Intl.DateTimeFormat('en-GB', { month: 'short', day: 'numeric', timeZone: 'UTC' });
export function formatDay(ms: number) {
  return day.format(ms);
}

export function formatYear(ms: number): string {
  return year.format(ms);
}

const DAY_MS = 86_400_000;

/**
 * Whole UTC days between the last daily close and today. The keyless daily
 * source can stop several days short of today, so the page labels its last
 * point as a close and says when the series is behind.
 */
export function closeLagDays(lastCloseMs: number, nowMs: number = Date.now()): number {
  const lastDay = Math.floor(lastCloseMs / DAY_MS);
  const today = Math.floor(nowMs / DAY_MS);
  return Math.max(0, today - lastDay);
}

/** A daily close older than yesterday means the source is behind. */
export const STALE_CLOSE_DAYS = 2;

export const halvings = BITCOIN_ERA_STARTS.slice(1).map((x) => ({ x, label: 'Halving' }));

export function bitcoinSeries(prices: DataPoint[]) {
  return stockToFlowSeries(prices, {
    model: PLANB_2019_MODEL,
    priceColor: 'var(--color-chain-btc)',
    modelColor: 'var(--color-foreground)',
  }).map((line) => ({ ...line, label: line.key === 'price' ? 'BTC' : 'S/F' }));
}
