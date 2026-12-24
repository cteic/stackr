import { holdingsAtom } from '@/lib/holdings-store';
import { hideBalanceAtom } from '@/lib/settings-store';
import type { Price } from '@stackr/models';
import { cleanup, render, screen } from '@testing-library/react';
import { getDefaultStore } from 'jotai';
import { afterEach, expect, it, vi } from 'vitest';

import HoldingsPage from './page';

vi.mock('@/components/header', () => ({ Header: () => null }));
vi.mock('@/lib/gold-price-queries', () => ({ useGoldPrice: () => ({ data: undefined }) }));
const mockPrices = vi.fn<() => Price[] | undefined>(() => undefined);

vi.mock('@stackr/queries', () => ({
  usePrices: () => ({ data: mockPrices() }),
  useStockQuotes: () => ({ data: undefined }),
}));

const store = getDefaultStore();
const createdAt = new Date(0).toISOString();

function seedHoldings() {
  store.set(holdingsAtom, [
    { id: crypto.randomUUID(), type: 'stock', symbol: 'ONE', name: 'One', shares: 7, createdAt },
    { id: crypto.randomUUID(), type: 'crypto', chain: 'btc', quantity: 0.25, createdAt },
    { id: crypto.randomUUID(), type: 'gold', unit: 'oz', quantity: 3, createdAt },
  ]);
}

afterEach(() => {
  cleanup();
  store.set(holdingsAtom, []);
  store.set(hideBalanceAtom, false);
  mockPrices.mockReset();
  mockPrices.mockReturnValue(undefined);
});

it('shows share, coin and gold quantities when balances are visible', () => {
  seedHoldings();
  render(<HoldingsPage />);
  expect(screen.getByText('7 shares')).toBeTruthy();
  expect(screen.getByText(/0\.25\d* BTC/)).toBeTruthy();
  expect(screen.getByText(/3 oz/)).toBeTruthy();
});

it('masks share, coin and gold quantities when balances are hidden', () => {
  seedHoldings();
  store.set(hideBalanceAtom, true);
  render(<HoldingsPage />);
  expect(screen.queryByText('7 shares')).toBeNull();
  expect(screen.queryByText(/0\.25\d* BTC/)).toBeNull();
  expect(screen.queryByText(/3 oz/)).toBeNull();
});

function quote(chain: Price['chain'], change24h: number, change24hMissing?: true): Price {
  return {
    chain,
    usdPrice: 100,
    fiatPrice: 100,
    currency: 'usd',
    change24h,
    ...(change24hMissing ? { change24hMissing } : {}),
    updatedAt: createdAt,
  };
}

it('shows no change for a missing 24h change, and +0.00% for a real zero', () => {
  store.set(holdingsAtom, [
    { id: crypto.randomUUID(), type: 'crypto', chain: 'btc', quantity: 1, createdAt },
    { id: crypto.randomUUID(), type: 'crypto', chain: 'eth', quantity: 1, createdAt },
  ]);
  mockPrices.mockReturnValue([quote('btc', 0, true), quote('eth', 0)]);
  render(<HoldingsPage />);
  expect(screen.getAllByText('+0.00%')).toHaveLength(1);
  expect(screen.getByText('24h change unavailable')).toBeTruthy();
});
