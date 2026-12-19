import { DEMO_CASH_HOLDING, DEMO_GOLD_HOLDING, DEMO_WALLETS } from '@/lib/demo-portfolio';
import { holdingsAtom, loadDemoHoldingsAtom } from '@/lib/holdings-store';
import { loadDemoWalletsAtom, walletsAtom } from '@/lib/wallet-store';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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
vi.mock('@/components/liquidation-health', () => ({ LiquidationHealth: () => null }));
vi.mock('@/components/wallet-card', () => ({ WalletCard: () => null }));
vi.mock('@/lib/gold-price-queries', () => ({ useGoldPrice: () => feeds.gold }));
vi.mock('@stackr/queries', () => ({
  useBalances: () => [],
  usePrices: () => feeds.crypto,
  usePriceHistory: () => ({}),
  useStockQuotes: () => feeds.stocks,
}));

const store = getDefaultStore();

function totalCard(): HTMLElement {
  const card = screen.getByText('Total Portfolio Value').parentElement;
  if (card === null) throw new Error('Total card not found');
  return card;
}
const createdAt = new Date(0).toISOString();
afterEach(() => {
  cleanup();
  store.set(holdingsAtom, []);
  store.set(walletsAtom, []);
  feeds.gold.data.fiatPerOunce = 400;
  feeds.stocks.data = [{ symbol: 'ONE', price: 120 }];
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
  rerender(<DashboardPage />);
  expect(screen.queryByRole('button', { name: 'Retry missing data' })).toBeNull();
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

it('keeps demo wallets and holdings out of the total once a real holding exists', () => {
  store.set(loadDemoWalletsAtom, DEMO_WALLETS);
  store.set(loadDemoHoldingsAtom, DEMO_CASH_HOLDING, DEMO_GOLD_HOLDING);
  store.set(holdingsAtom, [
    ...store.get(holdingsAtom),
    {
      id: crypto.randomUUID(),
      type: 'cash',
      label: 'Mine',
      amount: 1_000,
      currency: 'usd',
      interestRate: 0,
      createdAt,
    },
  ]);
  render(<DashboardPage />);
  expect(totalCard().textContent).toContain('$1,000.00');
  expect(
    screen.getByText(/Demo wallets and holdings are not included in your total\./)
  ).toBeTruthy();
});

it('totals a demo-only portfolio without the exclusion note', () => {
  store.set(loadDemoWalletsAtom, DEMO_WALLETS);
  store.set(loadDemoHoldingsAtom, DEMO_CASH_HOLDING, DEMO_GOLD_HOLDING);
  render(<DashboardPage />);
  expect(screen.getByText('Synthetic demo portfolio')).toBeTruthy();
  expect(screen.queryByText(/not included in your total/)).toBeNull();
  expect(totalCard().textContent).not.toContain('$1,000.00');
  expect(within(totalCard()).queryByText('$0.00')).toBeNull();
});
