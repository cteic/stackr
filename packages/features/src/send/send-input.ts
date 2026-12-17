import { chainMeta, validateAddress } from '@stackr/models';

export type SendChain = 'btc' | 'stx' | 'eth' | 'sol' | 'sui';
export type FeeTier = 'slow' | 'medium' | 'fast';

export const SEND_CHAINS: readonly SendChain[] = ['btc', 'stx', 'eth', 'sol', 'sui'];

export const SEND_CHAIN_DECIMALS: Record<SendChain, number> = {
  btc: chainMeta.btc.decimals,
  stx: chainMeta.stx.decimals,
  eth: chainMeta.eth.decimals,
  sol: chainMeta.sol.decimals,
  sui: chainMeta.sui.decimals,
};

export function isSendChain(value: unknown): value is SendChain {
  return (
    value === 'btc' || value === 'stx' || value === 'eth' || value === 'sol' || value === 'sui'
  );
}

const POSITIVE_OR_ZERO_DECIMAL_RE = /^(?:\d+(?:\.\d+)?|\.\d+)$/;

export interface ParseDecimalOptions {
  allowZero?: boolean;
}

/**
 * Exact base-10 decimal string to integer base-unit BigInt parser with zero
 * floating-point drift. Returns `null` on invalid syntax, negatives, scientific
 * notation, excess fractional digits, or (by default) zero.
 */
export function parseDecimalToBaseUnits(
  input: string,
  decimals: number,
  options?: ParseDecimalOptions
): bigint | null {
  if (!Number.isInteger(decimals) || decimals < 0) return null;
  const trimmed = input.trim();
  if (!POSITIVE_OR_ZERO_DECIMAL_RE.test(trimmed)) return null;

  const [wholePart = '', fracPart = ''] = trimmed.split('.');
  if (fracPart.length > decimals) return null;

  const scale = 10n ** BigInt(decimals);
  const whole = wholePart.length > 0 ? BigInt(wholePart) : 0n;
  const paddedFrac = decimals > 0 ? fracPart.padEnd(decimals, '0') : '';
  const frac = paddedFrac.length > 0 ? BigInt(paddedFrac) : 0n;
  const total = whole * scale + frac;

  if (options?.allowZero === true) return total;
  return total > 0n ? total : null;
}

/**
 * Format an integer base-unit BigInt back into a compact decimal string with
 * trailing fractional zeroes stripped.
 */
export function formatBaseUnitsShort(amount: bigint, decimals: number): string {
  const negative = amount < 0n;
  const abs = negative ? -amount : amount;
  const divisor = 10n ** BigInt(decimals);
  const whole = abs / divisor;
  const frac = abs % divisor;
  const fracText = decimals > 0 ? frac.toString().padStart(decimals, '0').replace(/0+$/, '') : '';
  const body = fracText === '' ? whole.toString() : `${whole.toString()}.${fracText}`;
  return negative ? `-${body}` : body;
}

export type SendInputValidation =
  { ok: true; recipient: string; baseUnits: bigint } | { ok: false; error: string };

export interface ValidateSendInputParams {
  chain: SendChain;
  recipient: string;
  amountText: string;
}

/**
 * Shared headless validation for BTC, STX, ETH, SOL, and SUI send forms across
 * mobile, web, and the MV3 browser extension.
 */
export function validateSendInput(params: ValidateSendInputParams): SendInputValidation {
  const recipient = params.recipient.trim();
  if (recipient === '') {
    return { ok: false, error: 'Enter a recipient address.' };
  }
  const addrCheck = validateAddress(params.chain, recipient);
  if (!addrCheck.valid) {
    return {
      ok: false,
      error: addrCheck.error ?? `Invalid ${params.chain.toUpperCase()} recipient address.`,
    };
  }
  const decimals = SEND_CHAIN_DECIMALS[params.chain];
  const baseUnits = parseDecimalToBaseUnits(params.amountText, decimals);
  if (baseUnits === null) {
    return {
      ok: false,
      error: `Enter a positive amount (up to ${decimals} decimal places).`,
    };
  }
  return { ok: true, recipient, baseUnits };
}
