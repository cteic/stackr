import { describe, expect, it } from 'vitest';
import type { Wallet } from '@stackr/models';
import { CONNECTED_LABEL, ownedBitcoinAddresses } from './owned-addresses';

function wallet(chain: Wallet['chain'], address: string, label: string): Wallet {
  return {
    id: '00000000-0000-4000-8000-000000000000',
    chain,
    address,
    label,
    createdAt: '2026-12-01T00:00:00.000Z',
  };
}

describe('ownedBitcoinAddresses', () => {
  it('takes watch-only Bitcoin wallets with their labels, then connected ones', () => {
    const owned = ownedBitcoinAddresses(
      [wallet('btc', 'bc1qsaved', 'Savings'), wallet('eth', '0xabc', 'Hot wallet')],
      { btc: ['bc1qlive'], eth: ['0xdef'] },
    );
    expect(owned).toEqual([
      { address: 'bc1qsaved', label: 'Savings' },
      { address: 'bc1qlive', label: CONNECTED_LABEL },
    ]);
  });

  it('is empty when the user tracks no Bitcoin address', () => {
    expect(ownedBitcoinAddresses([], {})).toEqual([]);
  });
});
