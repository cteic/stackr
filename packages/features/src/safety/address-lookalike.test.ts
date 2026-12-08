import { describe, expect, it } from 'vitest';
import { findLookAlike, sameAddress, toRanges } from './address-lookalike.js';

// A valid testnet legacy address, and a valid look-alike ground to share its
// first 17 and last 4 characters. A '1' sits inside both, which once fooled a
// checker that looked for a bech32 separator in every address.
const LEGACY = 'mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn';
const LEGACY_LOOKALIKE = 'mipcBbFg9gMiCh81KhkAgJvKcWt9iuJRfn';

// BIP 173's P2WPKH example, and the same with its middle replaced.
const SEGWIT = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const SEGWIT_LOOKALIKE = `bc1qw508${'l'.repeat(SEGWIT.length - 14)}v8f3t4`;

const owned = [
  { address: LEGACY, label: 'Test wallet' },
  { address: SEGWIT, label: 'Cold storage' },
];

describe('sameAddress', () => {
  it('matches bech32 regardless of case', () => {
    expect(sameAddress(SEGWIT, SEGWIT.toUpperCase())).toBe(true);
  });

  it('keeps base58 case-sensitive', () => {
    expect(sameAddress(LEGACY, LEGACY.toLowerCase())).toBe(false);
  });

  it('compares text that is not an address as written', () => {
    expect(sameAddress(' x ', 'x')).toBe(true);
  });
});

describe('toRanges', () => {
  it('joins neighbouring positions into runs', () => {
    expect(toRanges([3, 4, 5, 9])).toEqual([
      { start: 3, end: 6 },
      { start: 9, end: 10 },
    ]);
    expect(toRanges([])).toEqual([]);
  });
});

describe('findLookAlike', () => {
  it('flags a base58 look-alike and points at the characters that differ', () => {
    const match = findLookAlike(LEGACY_LOOKALIKE, owned);

    expect(match?.owned.label).toBe('Test wallet');
    expect(match?.leading).toBe(16);
    expect(match?.trailing).toBe(4);
    expect(match?.differing[0]?.start).toBe(17);
    expect(match?.differing.at(-1)?.end).toBe(LEGACY.length - 4);
  });

  it('flags a bech32 look-alike that shares the ends after bc1q', () => {
    const match = findLookAlike(SEGWIT_LOOKALIKE, owned);

    expect(match?.owned.label).toBe('Cold storage');
    expect(match?.differing).toEqual([{ start: 8, end: SEGWIT.length - 6 }]);
  });

  it('never flags the owned address itself, in any case', () => {
    expect(findLookAlike(SEGWIT.toUpperCase(), owned)).toBeUndefined();
    expect(findLookAlike(LEGACY, owned)).toBeUndefined();
  });

  it('does not flag an address that only shares the bc1q prefix', () => {
    expect(findLookAlike('bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq', owned)).toBeUndefined();
  });

  it('does not flag a match at one end only', () => {
    expect(findLookAlike('bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3ab', owned)).toBeUndefined();
  });

  it('does not compare across address types', () => {
    expect(findLookAlike('bc1pw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4', owned)).toBeUndefined();
  });

  it('ignores owned entries that are not addresses', () => {
    expect(findLookAlike(SEGWIT_LOOKALIKE, [{ address: 'not an address', label: 'x' }])).toBe(
      undefined,
    );
  });
});
