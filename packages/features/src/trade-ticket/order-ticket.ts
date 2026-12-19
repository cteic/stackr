import { computePositionLiquidationPx } from '../hyperliquid-paper/paper-engine.js';

const POSITIVE_DECIMAL_RE = /^(?:\d+(?:\.\d+)?|\.\d+)$/;

export interface ResolvedLimitPrice {
  valid: boolean;
  price: number | null;
  error: string | null;
}

export interface OrderTicketMetrics {
  notionalUsd: number;
  initialMarginUsd: number;
  estLiquidationPx: number | null;
}

/**
 * Strictly parse a positive decimal string. Rejects trailing junk (`100abc`),
 * zero, negatives, and non-finite inputs.
 */
export function parsePositiveDecimalInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!POSITIVE_DECIMAL_RE.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Resolve the limit price input for a perp order ticket. Only an empty input
 * falls back to `markPx`; any non-empty invalid string is rejected rather than
 * silently defaulting to market price.
 */
export function resolveLimitPriceInput(
  rawInput: string,
  markPx: number | undefined
): ResolvedLimitPrice {
  const trimmed = rawInput.trim();
  if (trimmed === '') {
    if (markPx !== undefined && Number.isFinite(markPx) && markPx > 0) {
      return { valid: true, price: markPx, error: null };
    }
    return { valid: false, price: null, error: null };
  }
  const parsed = parsePositiveDecimalInput(trimmed);
  if (parsed === null) {
    return {
      valid: false,
      price: null,
      error: 'Enter a valid positive limit price, or leave blank to use mark price.',
    };
  }
  return { valid: true, price: parsed, error: null };
}

/**
 * Compute pure order-ticket metrics (notional, initial margin, and estimated
 * isolated liquidation price) shared by Web, Mobile, and Extension UIs.
 */
export function computeOrderTicketMetrics(params: {
  price: number;
  size: number;
  leverage: number;
  side: 'buy' | 'sell';
  /** The market's max leverage; sets the maintenance margin exactly as the paper engine does. */
  maxLeverage?: number;
}): OrderTicketMetrics {
  const { price, size, leverage, side, maxLeverage } = params;

  if (
    !Number.isFinite(price) ||
    price <= 0 ||
    !Number.isFinite(size) ||
    size <= 0 ||
    !Number.isFinite(leverage) ||
    leverage <= 0
  ) {
    return { notionalUsd: 0, initialMarginUsd: 0, estLiquidationPx: null };
  }

  const notionalUsd = price * size;
  const initialMarginUsd = notionalUsd / leverage;
  const estLiquidationPx = computePositionLiquidationPx({
    coin: '',
    side: side === 'buy' ? 'long' : 'short',
    size,
    entryPx: price,
    leverage,
    marginUsd: initialMarginUsd,
    ...(maxLeverage !== undefined ? { maxLeverage } : {}),
  });

  return { notionalUsd, initialMarginUsd, estLiquidationPx };
}
