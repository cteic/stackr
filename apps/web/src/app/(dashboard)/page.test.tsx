import { holdingsAtom } from '@/lib/holdings-store';
import { walletsAtom } from '@/lib/wallet-store';
import type { NftAsset, NftProtocol } from '@stackr/models';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { getDefaultStore } from 'jotai';
import { afterEach, expect, it, vi } from 'vitest';

import DashboardPage from './page';

interface NftFeedResult {
  assets: NftAsset[];
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  failedProtocols: NftProtocol[];
  unavailableProtocols: NftProtocol[];
  refresh: () => void;
}

const feeds = vi.hoisted(() => ({
  stocks: { data: [{ symbol: 'ONE', price: 120 }], isLoading: false, refetch: vi.fn() },
  gold: { data: { fiatPerOunce: 400 }, isLoading: false, refetch: vi.fn() },
  crypto: { data: [], isLoading: false, isError: false, refetch: vi.fn() },
  nfts: vi.fn((_addressesByChain: unknown): NftFeedResult => ({
    assets: [],
    isLoading: false,
    isFetching: false,
    isError: false,
    failedProtocols: [],
    unavailableProtocols: [],
    refresh: vi.fn(),
  })),
  health: {
    positions: [],
    isLoading: false,
    isFetching: false,
    isError: false,
    failedProtocols: [],
    unavailableProtocols: [],
    refresh: vi.fn(),
  },
}));

vi.mock('@/components/header', () => ({ Header: () => null }));
vi.mock('@/components/recent-activity', () => ({ RecentActivity: () => null }));
vi.mock('@/lib/gold-price-queries', () => ({ useGoldPrice: () => feeds.gold }));
vi.mock('@stackr/queries', () => ({
  useBalances: () => [],
  usePrices: () => feeds.crypto,
  usePriceHistory: () => ({}),
  useStockQuotes: () => feeds.stocks,
  useNftHoldings: (addressesByChain: unknown) => feeds.nfts(addressesByChain),
  useHealthPositions: () => feeds.health,
}));

const store = getDefaultStore();
const createdAt = new Date(0).toISOString();
const BTC_ADDRESS = 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr';
const STX_ADDRESS = 'SP2X0TZ59D5SZ8ACQ6YMCHHNR2ZN51Z32E2CJ173';

afterEach(() => {
  cleanup();
  store.set(holdingsAtom, []);
  store.set(walletsAtom, []);
  feeds.gold.data.fiatPerOunce = 400;
  feeds.stocks.data = [{ symbol: 'ONE', price: 120 }];
  feeds.stocks.isLoading = false;
  feeds.nfts.mockReset();
  feeds.nfts.mockReturnValue({
    assets: [],
    isLoading: false,
    isFetching: false,
    isError: false,
    failedProtocols: [],
    unavailableProtocols: [],
    refresh: vi.fn(),
  });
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

function renderDashboard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <DashboardPage />
    </QueryClientProvider>
  );
}

it('shows Bitcoin Ordinals alongside Stacks NFTs on the dashboard', async () => {
  const ordinalAsset: NftAsset = {
    chain: 'btc',
    protocol: 'ordinal',
    contractId: 'ordinals',
    tokenId: `${'a'.repeat(64)}i0`,
    name: 'Inscription 1234',
    media: { url: 'https://ord.example/content/1', contentType: 'image/png' },
    owner: BTC_ADDRESS,
  };
  const sip9Asset: NftAsset = {
    chain: 'stx',
    protocol: 'sip9',
    contractId: `${STX_ADDRESS}.guild`,
    tokenId: '42',
    name: 'Explorer Guild #42',
    media: { url: 'https://ipfs.example/42.png', contentType: 'image/png' },
    owner: STX_ADDRESS,
  };
  feeds.nfts.mockReturnValue({
    assets: [sip9Asset, ordinalAsset],
    isLoading: false,
    isFetching: false,
    isError: false,
    failedProtocols: [],
    unavailableProtocols: [],
    refresh: vi.fn(),
  });

  store.set(walletsAtom, [
    { id: crypto.randomUUID(), chain: 'btc', address: BTC_ADDRESS, label: 'BTC', createdAt },
    { id: crypto.randomUUID(), chain: 'stx', address: STX_ADDRESS, label: 'STX', createdAt },
  ]);

  renderDashboard();

  expect(await screen.findByText('Inscription 1234')).toBeTruthy();
  expect(feeds.nfts).toHaveBeenCalledWith({ stx: [STX_ADDRESS], btc: [BTC_ADDRESS] });
  expect(screen.getByText('Explorer Guild #42')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('keeps the dashboard silent with no error warning when a BTC wallet has unconfigured Ordinals fallback', async () => {
  store.set(walletsAtom, [
    { id: crypto.randomUUID(), chain: 'btc', address: BTC_ADDRESS, label: 'BTC', createdAt },
  ]);
  feeds.nfts.mockReturnValue({
    assets: [],
    isLoading: false,
    isFetching: false,
    isError: false,
    failedProtocols: [],
    unavailableProtocols: ['ordinal'],
    refresh: vi.fn(),
  });

  renderDashboard();

  expect(await screen.findByText('Collectibles')).toBeTruthy();
  expect(feeds.nfts).toHaveBeenCalledWith({ btc: [BTC_ADDRESS] });
  expect(screen.getByText('No collectibles found')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(
    screen.getByText('Bitcoin Ordinals are not shown: no indexer is configured.')
  ).toBeTruthy();
});
