import { describe, expect, it } from 'vitest';

import { getTransactionRowDestination } from './transaction-row-destination';

describe('getTransactionRowDestination', () => {
  it('uses the Bitcoin detail route without opening a new tab', () => {
    const txid = 'a'.repeat(64);
    expect(getTransactionRowDestination('btc', txid)).toEqual({
      external: false,
      href: `/tx/btc/${txid}`,
    });
  });

  it('opens other chains in a protected separate tab', () => {
    expect(getTransactionRowDestination('eth', '0xabc')).toEqual({
      external: true,
      href: 'https://etherscan.io/tx/0xabc',
      target: '_blank',
      rel: 'noopener noreferrer',
    });
  });
});
