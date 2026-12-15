import type { DataPoint } from '@cteic/charts/core';
import type { ChartSeries } from '@cteic/charts/react';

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
