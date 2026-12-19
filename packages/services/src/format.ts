import type { Currency } from '@stackr/models';
import { currencyMeta } from '@stackr/models';

// Building an Intl.NumberFormat costs far more than formatting with one, and
// list rows and chart ticks format hundreds of values per render. Each
// formatter is built once per distinct option set and reused.
const fiatFormatters = new Map<Currency, Intl.NumberFormat>();
const cryptoFormatters = new Map<number, Intl.NumberFormat>();

function fiatFormatter(currency: Currency): Intl.NumberFormat {
  let formatter = fiatFormatters.get(currency);
  if (!formatter) {
    formatter = new Intl.NumberFormat(currencyMeta[currency].locale, {
      style: 'currency',
      currency: currency.toUpperCase(),
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    fiatFormatters.set(currency, formatter);
  }
  return formatter;
}

function cryptoFormatter(decimals: number): Intl.NumberFormat {
  let formatter = cryptoFormatters.get(decimals);
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-US', {
      minimumFractionDigits: 0,
      maximumFractionDigits: decimals,
    });
    cryptoFormatters.set(decimals, formatter);
  }
  return formatter;
}

export function formatFiat(value: number, currency: Currency = 'usd'): string {
  return fiatFormatter(currency).format(value);
}

/** @deprecated Use formatFiat(value, 'usd') instead */
export function formatUsd(value: number): string {
  return formatFiat(value, 'usd');
}

export function formatCrypto(value: number | string, decimals: number = 6): string {
  const num = typeof value === 'string' ? parseFloat(value) : value;
  if (isNaN(num)) return '0';

  return cryptoFormatter(decimals).format(num);
}

const DECIMAL_STRING_RE = /^([+\-\u2212]?)(\d+)(\.\d+)?$/;

/**
 * Groups the whole part of an exact decimal coin amount with thousands
 * separators, the same grouping fiat uses: "18500.00" becomes "18,500.00".
 * The fraction is kept exactly as given, so on-chain precision survives.
 * Anything that is not a plain decimal string is returned unchanged.
 */
export function formatCoinAmount(value: string): string {
  const match = DECIMAL_STRING_RE.exec(value.trim());
  if (match === null) return value;
  const [, sign = '', whole = '', fraction = ''] = match;
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}${grouped}${fraction}`;
}

export function formatChange(change: number): string {
  const sign = change >= 0 ? '+' : '';
  return `${sign}${change.toFixed(2)}%`;
}

function toValidDate(value: string | number | Date): Date | null {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

const UTC_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function utcParts(date: Date): { day: string; time: string } {
  const month = UTC_MONTHS[date.getUTCMonth()] ?? '';
  const hours = String(date.getUTCHours()).padStart(2, '0');
  const minutes = String(date.getUTCMinutes()).padStart(2, '0');
  return {
    day: `${date.getUTCDate()} ${month} ${date.getUTCFullYear()}`,
    time: `${hours}:${minutes}`,
  };
}

/**
 * An unambiguous calendar date in UTC, such as "15 Dec 2026". Built from UTC
 * fields, not the runtime locale, so every browser and test run agrees.
 */
export function formatUtcDate(value: string | number | Date): string {
  const date = toValidDate(value);
  return date === null ? String(value) : utcParts(date).day;
}

/** An unambiguous date and 24-hour time in UTC, such as "15 Dec 2026, 14:32 UTC". */
export function formatUtcDateTime(value: string | number | Date): string {
  const date = toValidDate(value);
  if (date === null) return String(value);
  const { day, time } = utcParts(date);
  return `${day}, ${time} UTC`;
}

/**
 * Masks an already-formatted fiat string when balances are hidden. Lives
 * alongside the other formatters so the web app and the platform-independent
 * @stackr/features layer share one masking convention.
 */
export function maskFiat(formatted: string, hidden: boolean): string {
  return hidden ? '••••' : formatted;
}
