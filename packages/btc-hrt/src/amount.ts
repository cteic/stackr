import { isIntegerString } from './result.ts';

export const MSAT_PER_SAT = 1000n;
export const SATS_PER_BTC = 100_000_000n;
const SAT_DECIMALS = 8;
const MSAT_DECIMALS = 11;

export interface AmountDisplay {
  sats: string;
  btc: string;
}

export function parseAmount(value: string): bigint {
  if (!isIntegerString(value))
    throw new RangeError(`Not a decimal integer: ${JSON.stringify(value)}`);
  return BigInt(value);
}

export function groupDigits(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatInteger(value: bigint): string {
  const sign = value < 0n ? '-' : '';
  const magnitude = value < 0n ? -value : value;
  return `${sign}${groupDigits(magnitude.toString())}`;
}

export function toDecimal(value: bigint, decimals: number): string {
  const sign = value < 0n ? '-' : '';
  const magnitude = value < 0n ? -value : value;
  const scale = 10n ** BigInt(decimals);
  const whole = magnitude / scale;
  const fraction = (magnitude % scale).toString().padStart(decimals, '0').replace(/0+$/, '');
  const fractionPart = fraction === '' ? '' : `.${fraction}`;
  return `${sign}${groupDigits(whole.toString())}${fractionPart}`;
}

function satsNoun(sats: bigint): string {
  return sats === 1n || sats === -1n ? 'sat' : 'sats';
}

export function describeSats(sats: string): AmountDisplay {
  const value = parseAmount(sats);
  return {
    sats: `${formatInteger(value)} ${satsNoun(value)}`,
    btc: `${toDecimal(value, SAT_DECIMALS)} BTC`,
  };
}

export function describeMsat(msat: string): AmountDisplay {
  const value = parseAmount(msat);
  const sats = value / MSAT_PER_SAT;
  const remainder = value % MSAT_PER_SAT;
  const satsText = `${formatInteger(sats)} ${satsNoun(sats)}`;
  return {
    sats: remainder === 0n ? satsText : `${satsText} + ${formatInteger(remainder)} msat`,
    btc: `${toDecimal(value, MSAT_DECIMALS)} BTC`,
  };
}
