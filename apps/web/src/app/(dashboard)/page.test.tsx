import { holdingsAtom } from '@/lib/holdings-store';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { getDefaultStore } from 'jotai';
import { afterEach, expect, it, vi } from 'vitest';

import DashboardPage from './page';

const feeds = vi.hoisted(() => ({
  stocks: { data: [{ symbol: 'ONE', price: 120 }], isLoading: false, refetch: vi.fn() },
  gold: { data: { fiatPerOunce: 400 }, isLoading: false, refetch: vi.fn() },
  crypto: { data: [], isLoading: false, isError: false, refetch: vi.fn() },
}));

vi.mock('@/components/header', () => ({ Header: () => null }));
vi.mock('@/components/recent-activity', () => ({ RecentActivity: () => null }));
vi.mock('@/lib/gold-price-queries', () => ({ useGoldPrice: () => feeds.gold }));
vi.mock('@stackr/queries', () => ({
  useBalances: () => [],
  usePrices: () => feeds.crypto,
  usePriceHistory: () => ({}),
  useStockQuotes: () => feeds.stocks,
}));

const store = getDefaultStore();
const createdAt = new Date(0).toISOString();
afterEach(() => {
  cleanup();
  store.set(holdingsAtom, []);
  feeds.gold.data.fiatPerOunce = 400;
  feeds.stocks.isLoading = false;
  vi.clearAllMocks();
});

it('waits for pending stock quotes, retries an omitted symbol and clears the warning on recovery', () => {
  store.set(holdingsAtom, [
    { id: crypto.randomUUID(), type: 'stock', symbol: 'ONE', name: 'One', shares: 1, createdAt },
    { id: crypto.randomUUID(), type: 'stock', symbol: 'TWO', name: 'Two', shares: 2, createdAt },
  ]);
  feeds.stocks.isLoading = true;
  const { rerender } = render(<DashboardPage />);
  expect(screen.queryByRole('button', { name: 'Retry missing data' })).toBeNull();
  feeds.stocks.isLoading = false;
  rerender(<DashboardPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Retry missing data' }));
  expect(feeds.stocks.refetch).toHaveBeenCalledOnce();
  expect(feeds.gold.refetch).not.toHaveBeenCalled();
  expect(feeds.crypto.refetch).not.toHaveBeenCalled();
  feeds.stocks.data.push({ symbol: 'TWO', price: 36 });
  try {
    rerender(<DashboardPage />);
    expect(screen.queryByRole('button', { name: 'Retry missing data' })).toBeNull();
  } finally {
    feeds.stocks.data.pop();
  }
});

it('treats a zero gold price as missing and retries only the gold feed', () => {
  store.set(holdingsAtom, [
    { id: crypto.randomUUID(), type: 'gold', unit: 'oz', quantity: 1, createdAt },
  ]);
  feeds.gold.data.fiatPerOunce = 0;
  render(<DashboardPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Retry missing data' }));
  expect(feeds.gold.refetch).toHaveBeenCalledOnce();
  expect(feeds.stocks.refetch).not.toHaveBeenCalled();
  expect(feeds.crypto.refetch).not.toHaveBeenCalled();
});
