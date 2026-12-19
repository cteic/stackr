import type { Wallet } from '@stackr/models';
import { describe, expect, it } from 'vitest';

import { buildCollectibleAddresses, hasCollectibleAddresses } from './collectible-addresses';

const CREATED_AT = '2026-12-16T00:00:00.000Z';

function wallet(chain: Wallet['chain'], address: string): Wallet {
  return {
    id: crypto.randomUUID(),
    chain,
    address,
    label: `${chain} wallet`,
    createdAt: CREATED_AT,
  };
}

describe('buildCollectibleAddresses', () => {
  it('groups and deduplicates watched and connected Stacks and Bitcoin addresses', () => {
    const btcAddr = 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr';
    const stxAddr = 'SP2X0TZ59D5SZ8ACQ6YMCHHNR2ZN51Z32E2CJ173';
    const result = buildCollectibleAddresses(
      [wallet('btc', btcAddr), wallet('stx', stxAddr), wallet('eth', '0x1234')],
      { btc: [btcAddr, 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4'], sol: ['So111'] }
    );

    expect(result).toEqual({
      stx: [stxAddr],
      btc: [btcAddr, 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4'],
    });
    expect(hasCollectibleAddresses(result)).toBe(true);
  });

  it('returns an empty map when no supported collectible chains are present', () => {
    const result = buildCollectibleAddresses([wallet('eth', '0x1234'), wallet('sol', 'So111')]);
    expect(result).toEqual({});
    expect(hasCollectibleAddresses(result)).toBe(false);
  });
});
