import type { Wallet } from '@stackr/models';
import { describe, expect, it } from 'vitest';

import { CONNECTED_LABEL, ownedBitcoinAddresses } from './owned-addresses';

function wallet(chain: Wallet['chain'], address: string, label: string): Wallet {
  return {
    id: `${chain}:${address}`,
    chain,
    address,
    label,
    createdAt: '2026-12-08T00:00:00.000Z',
  };
}

describe('ownedBitcoinAddresses', () => {
  it('reads watch-only Bitcoin wallets with their labels, then connected ones', () => {
    const owned = ownedBitcoinAddresses(
      [
        wallet('btc', 'bc1qwatched', 'Cold storage'),
        wallet('eth', '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045', 'Not Bitcoin'),
      ],
      { btc: ['bc1qconnected'], eth: ['0xabc'] }
    );

    expect(owned).toEqual([
      { address: 'bc1qwatched', label: 'Cold storage' },
      { address: 'bc1qconnected', label: CONNECTED_LABEL },
    ]);
  });

  it('is empty when the user has no Bitcoin wallets', () => {
    expect(ownedBitcoinAddresses([], {})).toEqual([]);
  });
});
