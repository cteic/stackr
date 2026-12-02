import { describe, expect, it } from 'vitest';

import { describeMsat, describeSats, formatInteger, groupDigits, toDecimal } from './amount.js';

describe('groupDigits', () => {
  it.each([
    ['0', '0'],
    ['999', '999'],
    ['1000', '1,000'],
    ['2500000', '2,500,000'],
    ['18446744073709551615', '18,446,744,073,709,551,615'],
  ])('groups %s as %s', (input, expected) => {
    expect(groupDigits(input)).toBe(expected);
  });
});

describe('formatInteger', () => {
  it.each([
    [0n, '0'],
    [-1n, '-1'],
    [-1234567n, '-1,234,567'],
  ])('formats %s as %s', (input, expected) => {
    expect(formatInteger(input)).toBe(expected);
  });
});

describe('toDecimal', () => {
  it.each([
    [0n, 8, '0'],
    [1n, 8, '0.00000001'],
    [250000n, 8, '0.0025'],
    [100_000_000n, 8, '1'],
    [1_000_000_000n, 8, '10'],
    [-150_000_000n, 8, '-1.5'],
    [967_878_534n, 11, '0.00967878534'],
    [2_100_000_000_000_000_000n, 11, '21,000,000'],
  ])('divides %s by 10^%s as %s', (value, decimals, expected) => {
    expect(toDecimal(value, decimals)).toBe(expected);
  });
});

describe('describeSats', () => {
  it.each([
    ['0', '0 sats', '0 BTC'],
    ['1', '1 sat', '0.00000001 BTC'],
    ['199996600', '199,996,600 sats', '1.999966 BTC'],
    ['-1', '-1 sat', '-0.00000001 BTC'],
    ['2100000000000000', '2,100,000,000,000,000 sats', '21,000,000 BTC'],
  ])('describes %s sats', (input, sats, btc) => {
    expect(describeSats(input)).toEqual({ sats, btc });
  });
});

describe('describeMsat', () => {
  it.each([
    ['2500000000', '2,500,000 sats', '0.025 BTC'],
    ['967878534', '967,878 sats + 534 msat', '0.00967878534 BTC'],
    ['1', '0 sats + 1 msat', '0.00000000001 BTC'],
    ['1000', '1 sat', '0.00000001 BTC'],
    // Above Number.MAX_SAFE_INTEGER: a float would round this.
    ['9007199254740993', '9,007,199,254,740 sats + 993 msat', '90,071.99254740993 BTC'],
  ])('describes %s msat', (input, sats, btc) => {
    expect(describeMsat(input)).toEqual({ sats, btc });
  });
});
