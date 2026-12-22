import { DEMO_WALLETS } from '@/lib/demo-portfolio';
import { btcUnitAtom, hideBalanceAtom } from '@/lib/settings-store';
import { connectedAddressesAtom, loadDemoWalletsAtom, walletsAtom } from '@/lib/wallet-store';
import type { Wallet } from '@stackr/models';
import { cleanup, render, screen, within } from '@testing-library/react';
import { getDefaultStore } from 'jotai';
import { afterEach, expect, describe as feature, it as scenario, vi } from 'vitest';

import { bdd } from '../../lib/bdd';
import WalletsPage from './page';

const { given, when, then } = bdd;

const LONG_BTC = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const CONNECTED_ETH = '0x52908400098527886E0F7030069857D2E4169EE7';
const WATCHED_ETH = '0xde709f2102306220921060314715629080e2fb77';

const balances = vi.hoisted(() => ({
  requested: [] as string[],
  byAddress: new Map<string, { rawBalance: string; balance: string }>(),
}));

vi.mock('@/components/header', () => ({ Header: () => null }));
vi.mock('@stackr/queries', () => ({
  useBalances: (wallets: Wallet[]) =>
    wallets.map((wallet) => {
      balances.requested.push(wallet.address);
      const found = balances.byAddress.get(wallet.address);
      return {
        data: found
          ? {
              chain: wallet.chain,
              address: wallet.address,
              ...found,
              updatedAt: '2026-12-15T08:00:00.000Z',
            }
          : undefined,
        isLoading: false,
        isError: !found,
      };
    }),
}));

const store = getDefaultStore();

let nextId = 0;

// Ids are UUIDs because the persisted list drops any record that is not one.
function watched(chain: Wallet['chain'], address: string, label: string): Wallet {
  nextId += 1;
  return {
    id: `00000000-0000-4000-8000-${String(nextId).padStart(12, '0')}`,
    label,
    chain,
    address,
    createdAt: '2026-12-01T00:00:00.000Z',
  };
}

function row(name: RegExp): HTMLElement {
  return screen.getByRole('link', { name });
}

afterEach(() => {
  cleanup();
  store.set(walletsAtom, []);
  store.set(connectedAddressesAtom, {});
  store.set(hideBalanceAtom, false);
  store.set(btcUnitAtom, 'btc');
  balances.requested.length = 0;
  balances.byAddress.clear();
});

feature('wallets page', () => {
  scenario('with nothing saved it points at adding a wallet', () => {
    given('no wallets', () => render(<WalletsPage />));
    then('the empty state links to the add wallet page', () => {
      expect(screen.getByText('No wallets yet')).toBeTruthy();
      expect(screen.getByRole('link', { name: 'Add a wallet' }).getAttribute('href')).toBe(
        '/wallet/add'
      );
      expect(screen.queryByRole('list', { name: 'Wallets' })).toBeNull();
    });
  });

  scenario('a watched wallet is labelled watch-only and links to its detail page', () => {
    given('one watched Bitcoin address with a balance', () => {
      balances.byAddress.set(LONG_BTC, { rawBalance: '50000000', balance: '0.5' });
      store.set(walletsAtom, [watched('btc', LONG_BTC, 'Cold storage')]);
      render(<WalletsPage />);
    });
    then('the row says watch-only in words and shows the whole address', () => {
      const link = row(/Cold storage/);
      expect(within(link).getByText('Watch-only')).toBeTruthy();
      expect(within(link).getByText(LONG_BTC)).toBeTruthy();
      expect(within(link).getByText(LONG_BTC).className).toContain('break-all');
      expect(link.getAttribute('href')).toBe(`/wallet/btc/${LONG_BTC}`);
    });
    then('its balance is shown', () => expect(screen.getByText('0.5 BTC')).toBeTruthy());
  });

  scenario('a connected address appears without being saved to the watch list', () => {
    given('one watched address and a different connected one', () => {
      store.set(walletsAtom, [watched('eth', WATCHED_ETH, 'Savings')]);
      store.set(connectedAddressesAtom, { eth: [CONNECTED_ETH] });
    });
    const before = when('the page renders', () => {
      const stored = localStorage.getItem('stackr-wallets');
      render(<WalletsPage />);
      return stored;
    });
    then('the connected row is labelled connected, for this session only', () => {
      const link = row(/0x5290/);
      expect(within(link).getByText('Connected')).toBeTruthy();
      expect(within(link).getByText(/this session only/)).toBeTruthy();
      expect(link.getAttribute('href')).toBe(`/wallet/eth/${CONNECTED_ETH}`);
    });
    then('the watched row stays watch-only', () =>
      expect(within(row(/Savings/)).getByText('Watch-only')).toBeTruthy()
    );
    then('the count names both kinds', () =>
      expect(screen.getByText(/2 wallets · 1 watch-only · 1 connected/)).toBeTruthy()
    );
    then('the saved watch list is untouched', () => {
      expect(store.get(walletsAtom).map((wallet) => wallet.address)).toEqual([WATCHED_ETH]);
      expect(localStorage.getItem('stackr-wallets')).toBe(before);
      expect(localStorage.getItem('stackr-wallets') ?? '').not.toContain(CONNECTED_ETH);
    });
  });

  scenario('an address that is both watched and connected is listed once', () => {
    given('the same address saved in checksum case and connected in lower case', () => {
      store.set(walletsAtom, [watched('eth', CONNECTED_ETH, 'Main')]);
      store.set(connectedAddressesAtom, { eth: [CONNECTED_ETH.toLowerCase()] });
      render(<WalletsPage />);
    });
    then('there is one row, marked connected and saved', () => {
      expect(screen.getAllByRole('listitem')).toHaveLength(1);
      const link = row(/Main/);
      expect(within(link).getByText('Connected')).toBeTruthy();
      expect(within(link).getByText(/saved to your watch list/)).toBeTruthy();
    });
  });

  scenario('demo wallets keep their demo label and never reach a live lookup', () => {
    given('the demo wallets are loaded', () => {
      store.set(loadDemoWalletsAtom, DEMO_WALLETS);
      render(<WalletsPage />);
    });
    then('each row carries a Demo badge', () => {
      const rows = screen.getAllByRole('listitem');
      expect(rows.length).toBe(DEMO_WALLETS.length);
      rows.forEach((item) => {
        expect(within(item).getByText('Demo')).toBeTruthy();
        expect(within(item).getByText(/Nothing is read from a network/)).toBeTruthy();
      });
    });
    then('the sample balance is shown from the local fixture', () =>
      expect(screen.getByText('1.42500000 BTC')).toBeTruthy()
    );
    then('no demo address was passed to the balance query', () => {
      expect(DEMO_WALLETS.length).toBeGreaterThan(1);
      DEMO_WALLETS.forEach((wallet) => expect(balances.requested).not.toContain(wallet.address));
    });
  });

  scenario('the Bitcoin unit and the balance mask are honoured', () => {
    given('a Bitcoin and a Stacks wallet in sats mode', () => {
      balances.byAddress.set(LONG_BTC, { rawBalance: '50000001', balance: '0.50000001' });
      balances.byAddress.set('SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7', {
        rawBalance: '18500000000',
        balance: '18500.00',
      });
      store.set(walletsAtom, [
        watched('btc', LONG_BTC, 'Cold storage'),
        watched('stx', 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7', 'Stacking'),
      ]);
      store.set(btcUnitAtom, 'sats');
      render(<WalletsPage />);
    });
    then('only the Bitcoin row switches to sats', () => {
      expect(screen.getByText('50,000,001 sats')).toBeTruthy();
      expect(screen.getByText('18,500.00 STX')).toBeTruthy();
    });
    when('balances are hidden', () => {
      cleanup();
      store.set(hideBalanceAtom, true);
      render(<WalletsPage />);
    });
    then('no amount is left on the page', () => {
      expect(screen.queryByText(/sats/)).toBeNull();
      expect(screen.queryByText(/STX$/)).toBeNull();
      expect(screen.getAllByText('••••')).toHaveLength(2);
    });
  });

  scenario('a failed balance read is not shown as zero', () => {
    given('a watched wallet whose balance could not be read', () => {
      store.set(walletsAtom, [watched('btc', LONG_BTC, 'Cold storage')]);
      render(<WalletsPage />);
    });
    then('the row says it could not load', () => {
      expect(screen.getByText("Couldn't load balance")).toBeTruthy();
      expect(screen.queryByText(/0 BTC/)).toBeNull();
    });
  });
});
