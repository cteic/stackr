import { describe, expect, it } from 'vitest';

import { formatChainSymbols } from './chain-labels';

describe('formatChainSymbols', () => {
  it('joins the chain symbols in the given order', () => {
    expect(formatChainSymbols(['btc', 'stx', 'eth'])).toBe('BTC · STX · ETH');
  });

  it('returns a single symbol without a separator', () => {
    expect(formatChainSymbols(['sol'])).toBe('SOL');
  });

  it('returns an empty label for no chains', () => {
    expect(formatChainSymbols([])).toBe('');
  });
});
