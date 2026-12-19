import type { Wallet } from '@stackr/models';
import { describe, expect, it } from 'vitest';

import { DEMO_BTC_ADDRESS, DEMO_ETH_ADDRESS, DEMO_STX_ADDRESS } from './demo-portfolio';
import { firstLiveAddress, liveWallets } from './live-wallets';

type WalletRef = Pick<Wallet, 'chain' | 'address'>;

const LIVE_ETH = '0xabababababababababababababababababababab';

describe('liveWallets', () => {
  it('drops demo wallets, matching demo addresses in any case', () => {
    const wallets: WalletRef[] = [
      { chain: 'btc', address: DEMO_BTC_ADDRESS },
      { chain: 'eth', address: DEMO_ETH_ADDRESS.toLowerCase() },
      { chain: 'stx', address: DEMO_STX_ADDRESS },
      { chain: 'eth', address: LIVE_ETH },
    ];
    expect(liveWallets(wallets)).toEqual([{ chain: 'eth', address: LIVE_ETH }]);
  });
});

describe('firstLiveAddress', () => {
  it('skips a demo wallet listed first and returns the live address', () => {
    const wallets: WalletRef[] = [
      { chain: 'eth', address: DEMO_ETH_ADDRESS },
      { chain: 'eth', address: LIVE_ETH },
    ];
    expect(firstLiveAddress(wallets, 'eth')).toBe(LIVE_ETH);
  });

  it('returns an empty string when only demo wallets exist', () => {
    expect(firstLiveAddress([{ chain: 'eth', address: DEMO_ETH_ADDRESS }], 'eth')).toBe('');
  });
});
