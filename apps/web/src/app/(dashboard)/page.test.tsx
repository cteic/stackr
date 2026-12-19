import { DEMO_CASH_HOLDING, DEMO_GOLD_HOLDING, DEMO_WALLETS } from '@/lib/demo-portfolio';
import { holdingsAtom, loadDemoHoldingsAtom } from '@/lib/holdings-store';
import { FIXED_SYNTHETIC_PRICES } from '@/lib/synthetic-prices';
import {
  syntheticPriceSeedsAtom,
  syntheticSeedsRestoredAtom,
} from '@/lib/use-synthetic-price-seeds';
import { loadDemoWalletsAtom, walletsAtom } from '@/lib/wallet-store';
import type { Chain, NftAsset, NftProtocol, Price, Wallet } from '@stackr/models';
import type { HealthAddressesByChain } from '@stackr/queries';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
    nfts: vi.fn((_addressesByChain: unknown): NftFeedResult => ({
      assets: [],
      isLoading: false,
      isFetching: false,
      isError: false,
      failedProtocols: [],
      unavailableProtocols: [],
      refresh: vi.fn(),
    })),
    healthPositions: {
      positions: [],
      isLoading: false,
      isFetching: false,
      isError: false,
      failedProtocols: [],
      unavailableProtocols: [],
      refresh: vi.fn(),
    },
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
  useNftHoldings: (addressesByChain: unknown) => feeds.nfts(addressesByChain),
  useHealthPositions: () => feeds.healthPositions,
}));

const store = getDefaultStore();

function totalCard(): HTMLElement {
  const card = screen.getByText('Total Portfolio Value').parentElement;
  if (card === null) throw new Error('Total card not found');
  return card;
}
const createdAt = vi.hoisted(() => new Date(0).toISOString());
const BTC_ADDRESS = 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr';
const STX_ADDRESS = 'SP2X0TZ59D5SZ8ACQ6YMCHHNR2ZN51Z32E2CJ173';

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
  store.set(syntheticPriceSeedsAtom, {});
  store.set(syntheticSeedsRestoredAtom, false);
  window.sessionStorage.clear();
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

function totalValue(): number {
  const match = totalCard().textContent?.match(/\$([\d,]+\.\d{2})/);
  return Number((match?.[1] ?? '').replaceAll(',', ''));
}

it('values the demo portfolio at the live price once one loads, without sending demo addresses', () => {
  store.set(loadDemoWalletsAtom, DEMO_WALLETS);
  const first = render(<DashboardPage />);
  const fixedTotal = totalValue();
  first.unmount();
  expect(feeds.priceRequests).toContainEqual(['btc', 'eth', 'stx', 'sol']);

  store.set(syntheticPriceSeedsAtom, {});
  feeds.crypto.data.push({
    chain: 'btc',
    usdPrice: 40_000,
    fiatPrice: 40_000,
    currency: 'usd',
    change24h: 1,
    updatedAt: createdAt,
  });
  render(<DashboardPage />);
  const demoBtc = 1.425;
  expect(totalValue()).toBeCloseTo(
    fixedTotal - demoBtc * (FIXED_SYNTHETIC_PRICES.btc.usdPrice - 40_000),
    2
  );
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

  expect(await screen.findByText('No collectibles found')).toBeTruthy();
  expect(feeds.nfts).toHaveBeenCalledWith({ btc: [BTC_ADDRESS] });
  expect(screen.getByText('Collectibles')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(
    screen.getByText('Bitcoin Ordinals are not shown: no indexer is configured.')
  ).toBeTruthy();
});

it('labels cash and gold in the allocation alongside crypto', async () => {
  store.set(loadDemoWalletsAtom, DEMO_WALLETS);
  store.set(loadDemoHoldingsAtom, DEMO_CASH_HOLDING, DEMO_GOLD_HOLDING);
  render(<DashboardPage />);
  expect(await screen.findByText(/^Cash \d+\.\d%$/)).toBeTruthy();
  expect(screen.getByText(/^Gold \d+\.\d%$/)).toBeTruthy();
  expect(screen.getByText(/^BTC \d+\.\d%$/)).toBeTruthy();
});

it('shows the Collectibles section with labelled demo collectibles for the demo portfolio', async () => {
  store.set(loadDemoWalletsAtom, DEMO_WALLETS);

  renderDashboard();

  expect(await screen.findByText('Demo · Explorer #7')).toBeTruthy();
  expect(feeds.nfts).toHaveBeenCalledWith({});
  expect(screen.getByText('Demo collectibles are samples. They are not on chain.')).toBeTruthy();
});
