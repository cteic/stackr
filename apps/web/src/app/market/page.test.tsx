import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import MarketsPage from './page';

const REAL_PRICE = 43_210;

vi.mock('@/components/header', () => ({ Header: () => null }));
vi.mock('@/components/market-chart-grid', () => ({
  MarketChartGrid: ({ last }: { last?: number }) => <output aria-label="Last price">{last}</output>,
}));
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

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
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
