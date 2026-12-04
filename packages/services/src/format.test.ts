import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatCrypto, formatFiat, formatUsd } from './format.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('formatFiat', () => {
  it('formats each currency in its own locale', () => {
    expect(formatFiat(1234.5, 'usd')).toBe('$1,234.50');
    expect(formatUsd(0.1)).toBe('$0.10');
    expect(formatFiat(1234.5, 'eur')).toBe(
      new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(1234.5),
    );
  });

  it('reuses one formatter per currency across calls', () => {
    formatFiat(1, 'gbp');
    const construct = vi.spyOn(Intl, 'NumberFormat');

    const results = Array.from({ length: 100 }, (_, i) => formatFiat(i, 'gbp'));

    expect(construct).not.toHaveBeenCalled();
    expect(results[0]).toBe(
      new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(0),
    );
    expect(results[99]).toBe(
      new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(99),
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
