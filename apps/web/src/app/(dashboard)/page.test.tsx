import { DEMO_CASH_HOLDING, DEMO_GOLD_HOLDING, DEMO_WALLETS } from '@/lib/demo-portfolio';
import { holdingsAtom, loadDemoHoldingsAtom } from '@/lib/holdings-store';
import { loadDemoWalletsAtom, walletsAtom } from '@/lib/wallet-store';
import type { Chain, Price, Wallet } from '@stackr/models';
import type { HealthAddressesByChain } from '@stackr/queries';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { getDefaultStore } from 'jotai';
import { afterEach, expect, it, vi } from 'vitest';

import DashboardPage from './page';

const feeds = vi.hoisted(() => {
  const cryptoData: Price[] = [];
  const priceRequests: Chain[][] = [];
  const health: { addresses: HealthAddressesByChain | null } = { addresses: null };
  return {
    stocks: { data: [{ symbol: 'ONE', price: 120 }], isLoading: false, refetch: vi.fn() },
    gold: { data: { fiatPerOunce: 400 }, isLoading: false, refetch: vi.fn() },
    crypto: { data: cryptoData, isLoading: false, isError: false, refetch: vi.fn() },
    priceRequests,
    health,
  };
});

vi.mock('@/components/header', () => ({ Header: () => null }));
vi.mock('@/components/recent-activity', () => ({ RecentActivity: () => null }));
vi.mock('@/components/liquidation-health', () => ({
  LiquidationHealth: ({ addressesByChain }: { addressesByChain: HealthAddressesByChain }) => {
    feeds.health.addresses = addressesByChain;
    return null;
  },
}));
vi.mock('@/components/wallet-card', () => ({ WalletCard: () => null }));
vi.mock('@/lib/gold-price-queries', () => ({ useGoldPrice: () => feeds.gold }));
vi.mock('@stackr/queries', () => ({
  useBalances: (wallets: Wallet[]) =>
    wallets.map((wallet) => ({
      data: {
        chain: wallet.chain,
        address: wallet.address,
        rawBalance: '1',
        balance: '1',
        updatedAt: createdAt,
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    })),
  usePrices: (chains: Chain[]) => {
    feeds.priceRequests.push(chains);
    return feeds.crypto;
  },
  usePriceHistory: () => ({}),
  useStockQuotes: () => feeds.stocks,
}));

const store = getDefaultStore();

function totalCard(): HTMLElement {
  const card = screen.getByText('Total Portfolio Value').parentElement;
  if (card === null) throw new Error('Total card not found');
  return card;
}
const createdAt = vi.hoisted(() => new Date(0).toISOString());
afterEach(() => {
  cleanup();
  store.set(holdingsAtom, []);
  store.set(walletsAtom, []);
  feeds.gold.data.fiatPerOunce = 400;
  feeds.stocks.data = [{ symbol: 'ONE', price: 120 }];
  feeds.stocks.isLoading = false;
  feeds.crypto.data.length = 0;
  feeds.priceRequests.length = 0;
  feeds.health.addresses = null;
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

it('prices and checks lending health only for live wallets when demo wallets sit alongside', async () => {
  const liveEth = '0xabababababababababababababababababababab';
  store.set(loadDemoWalletsAtom, DEMO_WALLETS);
  store.set(walletsAtom, [
    ...store.get(walletsAtom),
    { id: crypto.randomUUID(), label: 'Mine', chain: 'eth', address: liveEth, createdAt },
  ]);
  feeds.crypto.data.push({
    chain: 'eth',
    usdPrice: 2_000,
    fiatPrice: 2_000,
    currency: 'usd',
    change24h: 1,
    updatedAt: createdAt,
  });

  render(<DashboardPage />);

  expect(feeds.priceRequests.at(-1)).toEqual(['eth']);
  expect(screen.queryByText(/Some balances or quotes are unavailable/)).toBeNull();
  expect(totalCard().textContent).toContain('$2,000.00');
  await waitFor(() => expect(feeds.health.addresses).toEqual({ eth: [liveEth], sol: [], stx: [] }));
});
