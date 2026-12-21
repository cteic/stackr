import { DEMO_WALLETS } from '@/lib/demo-portfolio';
import { hideBalanceAtom } from '@/lib/settings-store';
import { connectedAddressesAtom, loadDemoWalletsAtom, walletsAtom } from '@/lib/wallet-store';
import type { Activity, Wallet } from '@stackr/models';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { getDefaultStore } from 'jotai';
import { afterEach, expect, describe as feature, it as scenario, vi } from 'vitest';

import { bdd } from '../../lib/bdd';
import ActivityPage from './page';

const { given, when, then } = bdd;

const BTC_ADDRESS = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const ETH_ADDRESS = '0xde709f2102306220921060314715629080e2fb77';
const BTC_TXID = '540dc188aade3a05e385d73ba750177cd61783df09f24fd962957c2633c040ed';

const feed = vi.hoisted(() => ({
  state: { items: [] as unknown[], status: 'ready' },
  refresh: vi.fn(),
}));

vi.mock('@/components/header', () => ({ Header: () => null }));
vi.mock('@/lib/controllers/activity-controller-provider', () => ({
  useActivityState: () => feed.state,
  useRefreshActivity: () => feed.refresh,
}));

const store = getDefaultStore();

const WALLET: Wallet = {
  id: '00000000-0000-4000-8000-000000000001',
  label: 'Cold storage',
  chain: 'btc',
  address: BTC_ADDRESS,
  createdAt: '2026-12-01T00:00:00.000Z',
};

function entry(index: number, overrides: Partial<Activity> = {}): Activity {
  const incoming = index % 2 === 0;
  return {
    hash: `${String(index).padStart(2, '0')}${BTC_TXID.slice(2)}`,
    chain: 'btc',
    type: incoming ? 'receive' : 'send',
    amount: `0.${String(index + 1).padStart(2, '0')}`,
    counterparty: 'bc1qother',
    timestamp: `2026-12-${String(28 - index).padStart(2, '0')}T10:00:00.000Z`,
    confirmed: true,
    source: 'btc',
    wallet: BTC_ADDRESS,
    direction: incoming ? 'incoming' : 'outgoing',
    category: 'transfer',
    ...overrides,
  };
}

function setFeed(items: Activity[], status = 'ready') {
  feed.state = { items, status };
}

function rows(): HTMLElement[] {
  return within(screen.getByRole('list', { name: 'Activity' })).getAllByRole('listitem');
}

afterEach(() => {
  cleanup();
  store.set(walletsAtom, []);
  store.set(connectedAddressesAtom, {});
  store.set(hideBalanceAtom, false);
  setFeed([]);
  feed.refresh.mockReset();
});

feature('activity page', () => {
  scenario('with no wallets it points at adding one', () => {
    given('nothing watched or connected', () => render(<ActivityPage />));
    then('the empty state links to the add wallet page and offers no filter', () => {
      expect(screen.getByText('No activity to show')).toBeTruthy();
      expect(screen.getByRole('link', { name: 'Add a wallet' }).getAttribute('href')).toBe(
        '/wallet/add'
      );
      expect(screen.queryByRole('group', { name: 'Direction' })).toBeNull();
    });
  });

  scenario('a connected Bitcoin address alone is a source of activity', () => {
    given('nothing watched, one connected Bitcoin address and a feed with entries', () => {
      store.set(connectedAddressesAtom, { btc: [BTC_ADDRESS] });
      setFeed([entry(0), entry(1)]);
      render(<ActivityPage />);
    });
    then('the rows and the filter show, and the empty state does not', () => {
      expect(rows()).toHaveLength(2);
      expect(screen.getByRole('group', { name: 'Direction' })).toBeTruthy();
      expect(screen.queryByText('No activity to show')).toBeNull();
    });
  });

  scenario('a connected Stacks address still loading is not an empty state', () => {
    given('nothing watched, one connected Stacks address and a loading feed', () => {
      store.set(connectedAddressesAtom, { stx: ['SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7'] });
      setFeed([], 'loading');
      render(<ActivityPage />);
    });
    then('loading is announced in place of the empty state', () => {
      expect(screen.getByRole('status', { name: 'Loading activity' })).toBeTruthy();
      expect(screen.queryByText('No activity to show')).toBeNull();
    });
  });

  scenario('it shows the full list, past the eight rows the dashboard keeps', () => {
    given('a watched wallet with twelve entries', () => {
      store.set(walletsAtom, [WALLET]);
      setFeed(Array.from({ length: 12 }, (_, index) => entry(index)));
      render(<ActivityPage />);
    });
    then('all twelve rows are listed, newest first', () => {
      expect(rows()).toHaveLength(12);
      expect(screen.getByTestId('activity-count').textContent).toContain('Showing 12 of 12');
      const times = rows().map((item) => item.querySelector('time')?.getAttribute('datetime'));
      expect(times[0]).toBe('2026-12-28T10:00:00.000Z');
      expect(times[11]).toBe('2026-12-17T10:00:00.000Z');
    });
    then('each time is a fixed UTC date and time, not a relative one', () =>
      expect(rows()[0]?.textContent).toContain('28 Dec 2026, 10:00 UTC')
    );
  });

  scenario('In and Out filter the complete set and keep the order', () => {
    given('twelve alternating entries', () => {
      store.set(walletsAtom, [WALLET]);
      setFeed(Array.from({ length: 12 }, (_, index) => entry(index)));
      render(<ActivityPage />);
    });
    when('In is chosen', () => fireEvent.click(screen.getByRole('button', { name: 'In' })));
    then('the six incoming rows remain, including ones past the eighth', () => {
      expect(rows()).toHaveLength(6);
      rows().forEach((item) => expect(item.textContent).toContain('Received'));
      expect(rows()[5]?.querySelector('time')?.getAttribute('datetime')).toBe(
        '2026-12-18T10:00:00.000Z'
      );
      expect(screen.getByTestId('activity-count').textContent).toContain('Showing 6 of 12');
      expect(screen.getByRole('button', { name: 'In' }).getAttribute('aria-pressed')).toBe('true');
    });
    when('Out is chosen', () => fireEvent.click(screen.getByRole('button', { name: 'Out' })));
    then('the six outgoing rows remain', () => {
      expect(rows()).toHaveLength(6);
      rows().forEach((item) => expect(item.textContent).toContain('Sent'));
    });
    when('All is chosen again', () => fireEvent.click(screen.getByRole('button', { name: 'All' })));
    then('every row is back', () => expect(rows()).toHaveLength(12));
  });

  scenario('an unknown direction is said in words and kept out of In and Out', () => {
    given('one incoming entry and one with no direction or amount', () => {
      store.set(walletsAtom, [WALLET]);
      setFeed([
        entry(0),
        entry(1, { type: 'unknown', direction: 'unknown', amount: null, category: 'unknown' }),
      ]);
      render(<ActivityPage />);
    });
    then('the row and a note both say the direction is unknown', () => {
      const unknown = rows()[1];
      expect(unknown?.textContent).toContain('Direction unavailable');
      expect(unknown?.textContent).toContain('Amount unavailable');
      expect(unknown?.textContent).not.toMatch(/Sent|Received/);
      expect(screen.getByTestId('activity-unknown').textContent).toContain(
        '1 entry has an unknown direction'
      );
    });
    when('Out is chosen', () => fireEvent.click(screen.getByRole('button', { name: 'Out' })));
    then('the unknown row is not presented as outgoing', () => {
      expect(screen.queryByRole('list', { name: 'Activity' })).toBeNull();
      expect(screen.getByText('No outgoing transactions in this list.')).toBeTruthy();
    });
  });

  scenario('an amount with an unknown direction carries no sign', () => {
    given('an entry with an amount but no direction', () => {
      store.set(walletsAtom, [WALLET]);
      setFeed([entry(0, { type: 'unknown', direction: 'unknown', amount: '0.25' })]);
      render(<ActivityPage />);
    });
    then('the amount is shown without a plus or minus', () => {
      expect(rows()[0]?.textContent).toContain('0.25 BTC');
      expect(rows()[0]?.textContent).not.toMatch(/[+−-]0\.25/);
    });
  });

  scenario('a pending entry is marked', () => {
    given('one confirmed and one unconfirmed entry', () => {
      store.set(walletsAtom, [WALLET]);
      setFeed([entry(0, { confirmed: false }), entry(1)]);
      render(<ActivityPage />);
    });
    then('only the unconfirmed row says Pending', () => {
      expect(rows()[0]?.textContent).toContain('Pending');
      expect(rows()[1]?.textContent).not.toContain('Pending');
    });
  });

  scenario('Bitcoin rows open in the app and other chains open their explorer', () => {
    given('a Bitcoin entry and an Ethereum entry', () => {
      store.set(walletsAtom, [WALLET]);
      setFeed([
        entry(0, { hash: BTC_TXID }),
        entry(1, { hash: '0xabc', chain: 'eth', source: 'eth', wallet: ETH_ADDRESS }),
      ]);
      render(<ActivityPage />);
    });
    then('the Bitcoin row links to the in-app transaction page', () => {
      const link = within(rows()[0] ?? document.body).getByRole('link');
      expect(link.getAttribute('href')).toBe(`/tx/btc/${BTC_TXID}`);
      expect(link.getAttribute('target')).toBeNull();
    });
    then('the Ethereum row opens the explorer in a new tab, safely', () => {
      const link = within(rows()[1] ?? document.body).getByRole('link');
      expect(link.getAttribute('href')).toContain('0xabc');
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    });
  });

  scenario('hidden balances remove every amount', () => {
    given('entries with balances hidden', () => {
      store.set(walletsAtom, [WALLET]);
      store.set(hideBalanceAtom, true);
      setFeed([entry(0), entry(1)]);
      render(<ActivityPage />);
    });
    then('no coin amount is on the page', () => {
      expect(screen.queryByText(/BTC$/)).toBeNull();
      expect(screen.getAllByText('••••')).toHaveLength(2);
    });
  });

  scenario('the first load shows a loading state, not an empty one', () => {
    given('a wallet whose feed is still loading', () => {
      store.set(walletsAtom, [WALLET]);
      setFeed([], 'loading');
      render(<ActivityPage />);
    });
    then('a loading status is announced and no empty message is shown', () => {
      expect(screen.getByRole('status', { name: 'Loading activity' })).toBeTruthy();
      expect(screen.queryByText('No transactions found yet.')).toBeNull();
    });
  });

  scenario('a wallet with no history says so', () => {
    given('a ready feed with nothing in it', () => {
      store.set(walletsAtom, [WALLET]);
      setFeed([], 'ready');
      render(<ActivityPage />);
    });
    then('the empty message is shown', () =>
      expect(screen.getByText('No transactions found yet.')).toBeTruthy()
    );
  });

  scenario('a failed load offers a retry', () => {
    given('a feed that failed on every network', () => {
      store.set(walletsAtom, [WALLET]);
      setFeed([], 'error');
      render(<ActivityPage />);
    });
    then('the failure is an alert and is not shown as an empty history', () => {
      expect(screen.getByRole('alert').textContent).toContain('could not be loaded');
      expect(screen.queryByText('No transactions found yet.')).toBeNull();
    });
    when('Retry is pressed', () => fireEvent.click(screen.getByRole('button', { name: 'Retry' })));
    then('the feed is asked to refresh once', () => expect(feed.refresh).toHaveBeenCalledTimes(1));
  });

  scenario('rows kept after a failed refresh are not called sample entries', () => {
    given('a watched wallet whose earlier rows outlive a failed refresh', () => {
      store.set(walletsAtom, [WALLET]);
      setFeed([entry(0), entry(1)], 'error');
      render(<ActivityPage />);
    });
    then('the alert says the rows may be out of date and offers a retry', () => {
      const alert = screen.getByRole('alert');
      expect(alert.textContent).toContain('could not be refreshed');
      expect(alert.textContent).toContain('may be out of date');
      expect(alert.textContent).not.toContain('sample entries');
      expect(within(alert).getByRole('button', { name: 'Retry' })).toBeTruthy();
      expect(rows()).toHaveLength(2);
    });
  });

  scenario('a failed load with only sample rows says they are samples', () => {
    given('the demo wallets and a feed that failed', () => {
      store.set(loadDemoWalletsAtom, DEMO_WALLETS);
      setFeed([], 'error');
      render(<ActivityPage />);
    });
    then('the alert calls the rows sample entries, not stale ones', () => {
      const alert = screen.getByRole('alert');
      expect(alert.textContent).toContain('The rows below are sample entries only.');
      expect(alert.textContent).not.toContain('out of date');
    });
  });

  scenario('a failed refresh with both kinds of row tells them apart', () => {
    given('the demo wallets, a watched wallet with earlier rows and a failed feed', () => {
      store.set(loadDemoWalletsAtom, DEMO_WALLETS);
      store.set(walletsAtom, [...store.get(walletsAtom), WALLET]);
      setFeed([entry(0)], 'error');
      render(<ActivityPage />);
    });
    then('the alert says live rows may be stale and Demo rows are samples', () => {
      const alert = screen.getByRole('alert');
      expect(alert.textContent).toContain('may be out of date');
      expect(alert.textContent).toContain('Rows marked Demo are sample entries.');
    });
  });

  scenario('sample wallets list their sample rows with a Demo mark', () => {
    given('the demo wallets and an idle live feed', () => {
      store.set(loadDemoWalletsAtom, DEMO_WALLETS);
      setFeed([], 'idle');
      render(<ActivityPage />);
    });
    then('sample rows are listed and each says Demo', () => {
      expect(rows().length).toBeGreaterThan(0);
      rows().forEach((item) => expect(item.textContent).toContain('Demo'));
    });
    const first = rows().map((item) => item.querySelector('time')?.getAttribute('datetime'));
    when('a filter is switched away and back', () => {
      fireEvent.click(screen.getByRole('button', { name: 'In' }));
      fireEvent.click(screen.getByRole('button', { name: 'All' }));
    });
    then('the order and timestamps have not moved', () =>
      expect(rows().map((item) => item.querySelector('time')?.getAttribute('datetime'))).toEqual(
        first
      )
    );
  });
});
