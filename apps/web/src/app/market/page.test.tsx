import type * as ChartAssetsModule from '@/lib/chart-assets';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import MarketsPage from './page';

const REAL_PRICE = 43_210;

const assetOverride = vi.hoisted(() => {
  const state: { options: ChartAssetsModule.ChartAsset[] | null } = { options: null };
  return state;
});

vi.mock('@/components/header', () => ({ Header: () => null }));
vi.mock('@/components/market-chart-grid', () => ({
  MarketChartGrid: ({
    last,
    isCrypto,
    syntheticChart,
    syntheticBook,
  }: {
    last?: number;
    isCrypto: boolean;
    syntheticChart?: boolean;
    syntheticBook?: boolean;
  }) => (
    <>
      <output aria-label="Last price">{last}</output>
      <output aria-label="Flags">
        {JSON.stringify({ isCrypto, syntheticChart, syntheticBook })}
      </output>
    </>
  ),
}));
vi.mock('@/lib/chart-assets', async (importOriginal) => {
  const actual = await importOriginal<typeof ChartAssetsModule>();
  return {
    ...actual,
    buildAssetOptions: (input: Parameters<typeof actual.buildAssetOptions>[0]) =>
      assetOverride.options ?? actual.buildAssetOptions(input),
  };
});
vi.mock('@stackr/queries', () => ({
  useLiveTicks: () => [],
  useOrderbook: () => ({ orderbook: null }),
  usePriceHistory: () => ({
    data: [
      { timestamp: 1_765_000_000_000, price: REAL_PRICE },
      { timestamp: 1_765_000_060_000, price: REAL_PRICE },
    ],
  }),
  useStockPriceHistory: () => ({ data: undefined }),
}));

function flags() {
  return JSON.parse(screen.getByLabelText('Flags').textContent ?? '{}');
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  assetOverride.options = null;
});

it('keeps real prices when the order book falls back, and invents them only on request', () => {
  render(<MarketsPage />);
  act(() => vi.advanceTimersByTime(10_000));
  expect(screen.getByRole('button', { name: 'Mock' })).toBeTruthy();
  expect(screen.getByLabelText('Last price').textContent).toBe(String(REAL_PRICE));

  fireEvent.click(screen.getByRole('button', { name: 'Mock' }));
  fireEvent.click(screen.getByRole('button', { name: 'Live' }));
  expect(screen.getByLabelText('Last price').textContent).not.toBe(String(REAL_PRICE));
});

it('labels the book as synthetic after the live feed falls back, and the chart only on request', () => {
  render(<MarketsPage />);
  expect(flags()).toMatchObject({ syntheticChart: false, syntheticBook: false });

  act(() => vi.advanceTimersByTime(10_000));
  expect(flags()).toMatchObject({ syntheticChart: false, syntheticBook: true });

  fireEvent.click(screen.getByRole('button', { name: 'Mock' }));
  expect(flags()).toMatchObject({ syntheticChart: false, syntheticBook: false });

  fireEvent.click(screen.getByRole('button', { name: 'Live' }));
  expect(flags()).toMatchObject({ syntheticChart: true, syntheticBook: true });
});
