import { DEMO_WALLETS } from '@/lib/demo-portfolio';
import { loadDemoWalletsAtom, walletsAtom } from '@/lib/wallet-store';
import { cleanup, render, screen } from '@testing-library/react';
import { getDefaultStore } from 'jotai';
import { afterEach, expect, it, vi } from 'vitest';

import CollectiblesPage from './page';

const nfts = vi.hoisted(() => ({
  hook: vi.fn((_addressesByChain: unknown) => ({
    assets: [],
    isLoading: false,
    isFetching: false,
    isError: false,
    failedProtocols: [],
    unavailableProtocols: [],
    refresh: () => undefined,
  })),
}));

vi.mock('@/components/header', () => ({ Header: () => null }));
vi.mock('@stackr/queries', () => ({
  useNftHoldings: (addressesByChain: unknown) => nfts.hook(addressesByChain),
}));

const store = getDefaultStore();

afterEach(() => {
  cleanup();
  store.set(walletsAtom, []);
  nfts.hook.mockClear();
});

it('shows labelled demo collectibles for the demo portfolio and reads no demo address', () => {
  store.set(loadDemoWalletsAtom, DEMO_WALLETS);
  render(<CollectiblesPage />);
  expect(screen.getByText('Demo · Explorer #7')).toBeTruthy();
  expect(screen.getByText('Demo · Inscription 1')).toBeTruthy();
  expect(screen.queryByText('No collectibles to show')).toBeNull();
  expect(nfts.hook).toHaveBeenCalledWith({});
});

it('asks for a Bitcoin or Stacks wallet when nothing is tracked', () => {
  render(<CollectiblesPage />);
  expect(screen.getByText('No collectibles to show')).toBeTruthy();
  expect(
    screen.getByText(/Add or connect a Bitcoin or Stacks wallet to see its collectibles here\./)
  ).toBeTruthy();
});
