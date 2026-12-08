import { ChainSchema } from '@stackr/models';
import { describe, expect, it } from 'vitest';

import { chainCoinLabel, chainCoinSrc, chainStatusText } from './chain-coin';

describe('chainCoinSrc', () => {
  it('points every chain at its token logo', () => {
    expect(ChainSchema.options.map(chainCoinSrc)).toEqual([
      '/tokens/btc.svg',
      '/tokens/stx.svg',
      '/tokens/eth.svg',
      '/tokens/sol.svg',
      '/tokens/sui.svg',
    ]);
  });
});

describe('chainCoinLabel', () => {
  it('names every chain by its ticker', () => {
    expect(ChainSchema.options.map(chainCoinLabel)).toEqual([
      'BTC icon',
      'STX icon',
      'ETH icon',
      'SOL icon',
      'SUI icon',
    ]);
  });
});

describe('chainStatusText', () => {
  it('says whether an address is connected for the chain', () => {
    expect(chainStatusText('btc', true)).toBe('Bitcoin: connected');
    expect(chainStatusText('sui', false)).toBe('Sui: not connected');
  });
});
