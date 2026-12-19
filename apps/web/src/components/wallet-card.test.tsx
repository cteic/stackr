import type { Wallet } from '@stackr/models';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { WalletCard } from './wallet-card';

vi.mock('@/lib/ens-queries', () => ({ useEnsName: () => ({ data: undefined }) }));

const wallet: Wallet = {
  id: 'w1',
  label: 'Cold storage',
  chain: 'btc',
  address: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
  createdAt: new Date(0).toISOString(),
};

const balance = {
  chain: 'btc' as const,
  address: wallet.address,
  rawBalance: '50000000',
  balance: '0.5',
  updatedAt: new Date(0).toISOString(),
};

afterEach(cleanup);

it('shows the coin amount when balances are visible', () => {
  render(<WalletCard wallet={wallet} balance={balance} />);
  expect(screen.getByText('0.5 BTC')).toBeTruthy();
});

it('masks the coin amount when balances are hidden', () => {
  render(<WalletCard wallet={wallet} balance={balance} hideBalance />);
  expect(screen.queryByText('0.5 BTC')).toBeNull();
  expect(screen.getByText('••••')).toBeTruthy();
});
