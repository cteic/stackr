import type { Activity } from '@stackr/models';
import { expect, describe as feature, it as scenario } from 'vitest';

import { bdd } from './bdd';
import { DEMO_BTC_ADDRESS, DEMO_STX_ADDRESS } from './demo-portfolio';
import {
  countUnknownDirection,
  demoWalletKey,
  filterActivities,
  mergeActivities,
} from './merged-activity';

const { given, when, then } = bdd;

function activity(hash: string, timestamp: string, overrides: Partial<Activity> = {}): Activity {
  return {
    hash,
    chain: 'btc',
    type: 'receive',
    amount: '0.1',
    counterparty: 'bc1qother',
    timestamp,
    confirmed: true,
    source: 'btc',
    wallet: 'bc1qsample',
    direction: 'incoming',
    category: 'transfer',
    ...overrides,
  };
}

feature('merged activity', () => {
  scenario('with no sample rows the feed is returned as it is', () => {
    const items = given('a controller feed', () => [
      activity('a', '2026-12-10T10:00:00.000Z'),
      activity('b', '2026-12-09T10:00:00.000Z'),
    ]);
    then('the very same list comes back', () => expect(mergeActivities([], items)).toBe(items));
  });

  scenario('sample rows and live rows interleave newest first', () => {
    const merged = when('both lists are merged', () =>
      mergeActivities(
        [activity('demo', '2026-12-10T09:00:00.000Z')],
        [activity('new', '2026-12-10T10:00:00.000Z'), activity('old', '2026-12-01T10:00:00.000Z')]
      )
    );
    then('the order follows the timestamps', () =>
      expect(merged.map((entry) => entry.hash)).toEqual(['new', 'demo', 'old'])
    );
  });

  scenario('rows with the same timestamp keep a stable order', () => {
    const same = '2026-12-10T10:00:00.000Z';
    const demo = [activity('d1', same), activity('d2', same)];
    const live = [activity('l1', same), activity('l2', same)];
    then('merging twice gives the same order, sample rows first', () => {
      const first = mergeActivities(demo, live).map((entry) => entry.hash);
      expect(first).toEqual(['d1', 'd2', 'l1', 'l2']);
      expect(mergeActivities(demo, live).map((entry) => entry.hash)).toEqual(first);
    });
  });

  scenario('the direction filter runs over the complete list', () => {
    const entries = given('twelve rows, more than the dashboard shows', () =>
      Array.from({ length: 12 }, (_, index) =>
        activity(`h${String(index)}`, `2026-12-${String(28 - index)}T10:00:00.000Z`, {
          direction: index % 2 === 0 ? 'incoming' : 'outgoing',
          type: index % 2 === 0 ? 'receive' : 'send',
        })
      )
    );
    then('All keeps every row in order', () =>
      expect(filterActivities(entries, 'all')).toEqual(entries)
    );
    then('In and Out each find rows beyond the eighth', () => {
      expect(filterActivities(entries, 'in')).toHaveLength(6);
      expect(filterActivities(entries, 'out').map((entry) => entry.hash)).toEqual([
        'h1',
        'h3',
        'h5',
        'h7',
        'h9',
        'h11',
      ]);
    });
  });

  scenario('an unknown direction is never filed as in or out', () => {
    const entries = given('one row of each direction', () => [
      activity('in', '2026-12-10T10:00:00.000Z'),
      activity('unknown', '2026-12-09T10:00:00.000Z', {
        direction: 'unknown',
        type: 'unknown',
        amount: null,
        category: 'unknown',
      }),
      activity('out', '2026-12-08T10:00:00.000Z', { direction: 'outgoing', type: 'send' }),
    ]);
    then('it is counted', () => expect(countUnknownDirection(entries)).toBe(1));
    then('it shows under All only', () => {
      expect(filterActivities(entries, 'all').map((entry) => entry.hash)).toContain('unknown');
      expect(filterActivities(entries, 'in').map((entry) => entry.hash)).toEqual(['in']);
      expect(filterActivities(entries, 'out').map((entry) => entry.hash)).toEqual(['out']);
    });
  });

  scenario('only sample wallets contribute to the memo key', () => {
    then('a live address is left out and the key ignores array identity', () => {
      const wallets = [
        { chain: 'btc' as const, address: DEMO_BTC_ADDRESS },
        { chain: 'btc' as const, address: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4' },
        { chain: 'stx' as const, address: DEMO_STX_ADDRESS },
      ];
      expect(demoWalletKey(wallets)).toBe(`btc:${DEMO_BTC_ADDRESS}|stx:${DEMO_STX_ADDRESS}`);
      expect(demoWalletKey([...wallets])).toBe(demoWalletKey(wallets));
      expect(demoWalletKey([])).toBe('');
    });
  });
});
