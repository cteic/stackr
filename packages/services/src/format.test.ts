import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  formatChange,
  formatCoinAmount,
  formatCrypto,
  formatFiat,
  formatUsd,
  formatUtcDate,
  formatUtcDateTime,
  maskFiat,
} from './format.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('formatFiat', () => {
  it('formats each currency in its own locale', () => {
    expect(formatFiat(1234.5, 'usd')).toBe('$1,234.50');
    expect(formatUsd(0.1)).toBe('$0.10');
    expect(formatFiat(1234.5, 'eur')).toBe(
      new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(1234.5)
    );
  });

  it('reuses one formatter per currency across calls', () => {
    formatFiat(1, 'gbp');
    const construct = vi.spyOn(Intl, 'NumberFormat');

    const results = Array.from({ length: 100 }, (_, i) => formatFiat(i, 'gbp'));

    expect(construct).not.toHaveBeenCalled();
    expect(results[0]).toBe(
      new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(0)
    );
    expect(results[99]).toBe(
      new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(99)
    );
    expect(formatFiat(1234.5, 'usd')).toBe('$1,234.50');
  });
});

describe('formatCrypto', () => {
  it('trims to the requested decimals', () => {
    expect(formatCrypto(1.23456789, 4)).toBe('1.2346');
    expect(formatCrypto('2.5')).toBe('2.5');
    expect(formatCrypto('not a number')).toBe('0');
  });

  it('reuses one formatter per decimal count across calls', () => {
    formatCrypto(1, 3);
    const construct = vi.spyOn(Intl, 'NumberFormat');

    const results = Array.from({ length: 100 }, (_, i) => formatCrypto(i + 0.12345, 3));

    expect(construct).not.toHaveBeenCalled();
    expect(results[0]).toBe('0.123');
    expect(results[99]).toBe('99.123');
    expect(formatCrypto(1.23456789, 4)).toBe('1.2346');
    expect(formatCrypto(1.23456789, 3)).toBe('1.235');
  });
});

describe('formatChange', () => {
  it('prefixes a plus sign on gains and flat moves', () => {
    expect(formatChange(1.234)).toBe('+1.23%');
    expect(formatChange(0)).toBe('+0.00%');
  });

  it('keeps the minus sign on losses', () => {
    expect(formatChange(-2.5)).toBe('-2.50%');
  });
});

describe('maskFiat', () => {
  it('hides the value when balances are hidden', () => {
    expect(maskFiat('$1,234.50', true)).toBe('••••');
  });

  it('shows the value otherwise', () => {
    expect(maskFiat('$1,234.50', false)).toBe('$1,234.50');
  });
});

describe('formatCoinAmount', () => {
  it('groups thousands the same way fiat does', () => {
    expect(formatCoinAmount('18500.00')).toBe('18,500.00');
    expect(formatCoinAmount('1234567.8')).toBe('1,234,567.8');
    expect(formatFiat(18500, 'usd')).toBe('$18,500.00');
  });

  it('keeps the fraction exactly as given', () => {
    expect(formatCoinAmount('1.42500000')).toBe('1.42500000');
    expect(formatCoinAmount('12345.123456789012345678')).toBe('12,345.123456789012345678');
  });

  it('keeps a leading sign and leaves small or non-numeric values alone', () => {
    expect(formatCoinAmount('-2500')).toBe('-2,500');
    expect(formatCoinAmount('999')).toBe('999');
    expect(formatCoinAmount('n/a')).toBe('n/a');
  });
});

describe('formatUtcDateTime', () => {
  it('prints day, short month, year and 24-hour UTC time', () => {
    expect(formatUtcDateTime('2026-12-15T08:00:00.000Z')).toBe('15 Dec 2026, 08:00 UTC');
    expect(formatUtcDateTime(Date.UTC(2026, 8, 5, 14, 32))).toBe('5 Sep 2026, 14:32 UTC');
  });

  it('uses the UTC day, not the runtime time zone', () => {
    expect(formatUtcDateTime('2026-12-15T23:30:00-05:00')).toBe('16 Dec 2026, 04:30 UTC');
  });

  it('returns the input when it is not a date', () => {
    expect(formatUtcDateTime('not a date')).toBe('not a date');
  });

  it('keeps a year with more than four digits intact', () => {
    expect(formatUtcDateTime('+010000-01-01T00:01:00Z')).toBe('1 Jan 10000, 00:01 UTC');
  });
});

describe('formatUtcDate', () => {
  it('prints an unambiguous UTC date', () => {
    expect(formatUtcDate('2026-12-15T08:00:00.000Z')).toBe('15 Dec 2026');
  });
});
