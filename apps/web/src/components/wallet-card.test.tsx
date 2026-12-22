import type { Wallet } from '@stackr/models';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, describe as feature, it, vi } from 'vitest';

import { bdd } from '../lib/bdd';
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

const { given, then } = bdd;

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

feature('wallet card Bitcoin unit', () => {
  it('shows a Bitcoin balance in sats when that unit is chosen', () => {
    given('a Bitcoin card in sats', () =>
      render(<WalletCard wallet={wallet} balance={balance} btcUnit="sats" />)
    );
    then('the amount is the raw sat count', () => {
      expect(screen.getByText('50,000,000 sats')).toBeTruthy();
      expect(screen.queryByText('0.5 BTC')).toBeNull();
    });
  });

  it('keeps the sat amount off the page when balances are hidden', () => {
    given('a hidden Bitcoin card in sats', () =>
      render(<WalletCard wallet={wallet} balance={balance} btcUnit="sats" hideBalance />)
    );
    then('only the mask is shown', () => {
      expect(screen.queryByText(/sats/)).toBeNull();
      expect(screen.getByText('••••')).toBeTruthy();
    });
  });

  it('leaves a Stacks balance alone in sats mode', () => {
    const stxWallet: Wallet = {
      ...wallet,
      id: 'w2',
      chain: 'stx',
      address: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7',
    };
    given('a Stacks card in sats', () =>
      render(
        <WalletCard
          wallet={stxWallet}
          balance={{
            chain: 'stx',
            address: stxWallet.address,
            rawBalance: '18500000000',
            balance: '18500.00',
            updatedAt: new Date(0).toISOString(),
          }}
          btcUnit="sats"
        />
      )
    );
    then('it still reads in STX', () => {
      expect(screen.getByText('18,500.00 STX')).toBeTruthy();
      expect(screen.queryByText(/sats/)).toBeNull();
    });
  });
});
