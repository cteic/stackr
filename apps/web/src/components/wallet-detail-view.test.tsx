import { DEMO_BTC_ADDRESS, DEMO_STX_ADDRESS } from '@/lib/demo-portfolio';
import { btcUnitAtom, hideBalanceAtom } from '@/lib/settings-store';
import { walletsAtom } from '@/lib/wallet-store';
import type * as QueriesModule from '@stackr/queries';
import { cleanup, render, screen } from '@testing-library/react';
import { getDefaultStore } from 'jotai';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { WalletDetailView } from './wallet-detail-view';

const store = getDefaultStore();

const BTC_ADDRESS = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const SOL_ADDRESS = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';

// The header drags in the wallet-connect modal and every wallet adapter with
// it; none of that is under test here.
vi.mock('@/components/header', () => ({ Header: () => null }));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }) }));

vi.mock('@stackr/analytics', () => ({ track: () => {} }));

const trackWallet = () => {};

vi.mock('@/lib/controllers/activity-controller-provider', () => ({
  useActivityState: () => ({ items: [], status: 'ready' }),
  useTrackWallet: () => trackWallet,
}));

vi.mock('@stackr/queries', async () => {
  const actual = await vi.importActual<typeof QueriesModule>('@stackr/queries');
  return {
    ...actual,
    useBalance: () => ({ data: undefined, isLoading: false, error: null }),
    usePrices: () => ({ data: undefined }),
    useTokenPositions: () => ({ data: [], isLoading: false, isError: false, error: null }),
  };
});

afterEach(() => {
  cleanup();
  store.set(hideBalanceAtom, false);
  store.set(btcUnitAtom, 'btc');
  store.set(walletsAtom, []);
});

describe('WalletDetailView privacy & synthetic demo', () => {
  it('masks balance, fiat value, and transaction amounts when hideBalance is enabled', () => {
    render(<WalletDetailView chain="btc" address={DEMO_BTC_ADDRESS} />);

    expect(screen.getByText('1.42500000 BTC')).toBeTruthy();

    store.set(hideBalanceAtom, true);
    cleanup();
    render(<WalletDetailView chain="btc" address={DEMO_BTC_ADDRESS} />);

    expect(screen.queryByText('1.42500000 BTC')).toBeNull();
    expect(screen.getAllByText('••••').length).toBeGreaterThanOrEqual(2);
  });
});

describe('WalletDetailView token positions', () => {
  it('shows the Tokens panel on a chain that has a token adapter', () => {
    render(<WalletDetailView chain="sol" address={SOL_ADDRESS} />);

    expect(screen.getByText('Tokens')).toBeTruthy();
    expect(screen.getByText('No token balances on this account.')).toBeTruthy();
  });

  it('omits the Tokens panel on a chain with no token adapter', () => {
    // Without the chain guard the panel renders anyway, and its disabled query
    // leaves it stuck on "No token balances on this account." — which reads as
    // an empty Bitcoin wallet rather than a chain we read no token layer for.
    render(<WalletDetailView chain="btc" address={BTC_ADDRESS} />);

    expect(screen.queryByText('Tokens')).toBeNull();
    expect(screen.queryByText('No token balances on this account.')).toBeNull();
  });
});

describe('WalletDetailView header', () => {
  it('puts the edit control on the title row, beside the wallet name', () => {
    store.set(walletsAtom, [
      {
        id: crypto.randomUUID(),
        label: 'Cold storage',
        chain: 'btc',
        address: BTC_ADDRESS,
        createdAt: new Date(0).toISOString(),
      },
    ]);
    render(<WalletDetailView chain="btc" address={BTC_ADDRESS} />);

    const heading = screen.getByRole('heading', { level: 1, name: 'Cold storage' });
    const edit = screen.getByRole('button', { name: 'Edit wallet label' });
    expect(edit.parentElement).toBe(heading.parentElement);
  });
});

describe('WalletDetailView Bitcoin unit', () => {
  it('shows a Bitcoin balance in sats when that unit is chosen', () => {
    store.set(btcUnitAtom, 'sats');
    render(<WalletDetailView chain="btc" address={DEMO_BTC_ADDRESS} />);

    expect(screen.getByText('142,500,000 sats')).toBeTruthy();
    expect(screen.queryByText('1.42500000 BTC')).toBeNull();
  });

  it('removes the sat amount when balances are hidden', () => {
    store.set(btcUnitAtom, 'sats');
    store.set(hideBalanceAtom, true);
    render(<WalletDetailView chain="btc" address={DEMO_BTC_ADDRESS} />);

    expect(screen.queryByText('142,500,000 sats')).toBeNull();
  });

  it('leaves a Stacks balance in STX', () => {
    store.set(btcUnitAtom, 'sats');
    render(<WalletDetailView chain="stx" address={DEMO_STX_ADDRESS} />);

    expect(screen.getByText('18,500.00 STX')).toBeTruthy();
  });
});
