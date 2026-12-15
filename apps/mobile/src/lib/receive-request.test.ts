import { describe, expect, it } from 'vitest';

import type { WalletAccount } from './accounts';
import { resolveReceiveRequest } from './receive-request';

const own = 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr';
const accounts: WalletAccount[] = [
  {
    source: 'local',
    wallet: {
      id: 'btc-1',
      chain: 'btc',
      address: own,
      label: 'Bitcoin',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  },
];

describe('resolveReceiveRequest', () => {
  it('returns the address this wallet holds for the chain', () => {
    expect(resolveReceiveRequest('btc', accounts)).toEqual({
      ok: true,
      chain: 'btc',
      address: own,
    });
  });

  it('refuses a chain this wallet has no account for', () => {
    expect(resolveReceiveRequest('stx', accounts)).toMatchObject({ ok: false });
  });

  it.each([undefined, '', 'doge'])('refuses an unsupported chain: %s', (chain) => {
    expect(resolveReceiveRequest(chain, accounts)).toMatchObject({ ok: false });
  });

  it('resolves a watched wallet by its saved id, never by falling back to an owned one', () => {
    const cold = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
    const wallets = accounts.map(({ wallet }) => ({ ...wallet, id: 'watch-1', address: cold }));
    expect(resolveReceiveRequest('btc', accounts, { id: 'watch-1', wallets })).toMatchObject({
      address: cold,
    });
    expect(resolveReceiveRequest('btc', accounts, { id: 'unknown', wallets })).toMatchObject({
      ok: false,
    });
  });
});
