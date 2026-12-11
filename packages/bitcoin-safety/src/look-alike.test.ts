import { describe, expect, it } from 'vitest';

import { addressShape, differingPositions, lookAlikeMatch, looksAlike } from './look-alike.js';

const LEGACY = 'mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn';
const SEGWIT = 'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx';

describe('look-alike addresses', () => {
  it.each([
    [SEGWIT, { format: 'segwit', fixed: 'tb1q', compared: SEGWIT.slice(4) }],
    [SEGWIT.toUpperCase(), { format: 'segwit', fixed: 'tb1q', compared: SEGWIT.slice(4) }],
    [LEGACY, { format: 'base58', fixed: 'm', compared: LEGACY.slice(1) }],
    ['tb1Qw508', null],
    ['hello', null],
  ])('reads the shape of %j', (address, shape) => {
    expect(addressShape(address)).toEqual(shape);
  });

  it('treats 1 as an ordinary character in a base58 address', () => {
    const attacker = 'mipcXXXXXXXXXXXXXXXXXXXXXXXXXXJRfn';

    expect(lookAlikeMatch(LEGACY, attacker)).toEqual({ leading: 3, trailing: 4 });
    expect(looksAlike(LEGACY, attacker)).toBe(true);
  });

  it.each([
    ['the same address', SEGWIT, SEGWIT],
    ['the same address in upper case', SEGWIT, SEGWIT.toUpperCase()],
    ['a different type', SEGWIT, LEGACY],
    ['segwit v0 and v1', SEGWIT, `tb1p${SEGWIT.slice(4)}`],
    ['two leading characters only', SEGWIT, `tb1qw5zz${SEGWIT.slice(8)}`.replace(/.{4}$/, 'zzzz')],
    ['a match at the end only', LEGACY, 'mXXXXXXXXXXXXXXXXXXXXXXXXXXXXZJRfn'],
  ])('does not flag %s', (_label, a, b) => {
    expect(looksAlike(a, b)).toBe(false);
  });

  it('highlights differences case-insensitively for bech32 only', () => {
    expect(differingPositions(SEGWIT, SEGWIT.toUpperCase())).toEqual([]);
    expect(differingPositions('mAbc', 'mabc')).toEqual([1]);
  });
});
