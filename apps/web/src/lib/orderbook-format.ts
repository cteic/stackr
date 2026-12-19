import { formatHyperliquidPrice, hyperliquidPriceDecimals } from '@stackr/services';

/**
 * Order-book and ticker price formatting that follows Hyperliquid's perp tick
 * rule: at most 5 significant figures and at most `6 - szDecimals` decimals,
 * with integer prices always allowed. Each price is rendered from the exact
 * string an order at that price would carry, so the screen never shows a
 * price the venue would round to something else.
 */

function isPositivePrice(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

function safePriceDecimals(price: number, szDecimals: number): number | null {
  if (!isPositivePrice(price)) return null;
  try {
    return hyperliquidPriceDecimals(price, szDecimals);
  } catch {
    return null;
  }
}

/**
 * Decimal places for a column of book prices: the widest tick any row allows,
 * so every row in one book shows the same number of decimals and aligns.
 */
export function orderBookPriceDecimals(prices: readonly number[], szDecimals: number): number {
  let decimals = 0;
  for (const price of prices) {
    const rowDecimals = safePriceDecimals(price, szDecimals);
    if (rowDecimals !== null && rowDecimals > decimals) decimals = rowDecimals;
  }
  return decimals;
}

function groupThousands(whole: string): string {
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Formats a USD price at the venue's tick precision, padded with zeros to
 * `decimals` places. Without `decimals` the price uses its own tick width.
 * Returns "-" for a price the venue cannot carry (zero, negative or not
 * finite).
 */
export function formatHyperliquidUsdPrice(
  price: number,
  szDecimals: number,
  decimals?: number
): string {
  if (!isPositivePrice(price)) return '-';
  let exact: string;
  try {
    exact = formatHyperliquidPrice(price, szDecimals);
  } catch {
    return '-';
  }
  const [whole = '0', fraction = ''] = exact.split('.');
  const width = Math.max(decimals ?? safePriceDecimals(price, szDecimals) ?? 0, fraction.length);
  const paddedFraction = fraction.padEnd(width, '0');
  if (paddedFraction === '') return `$${groupThousands(whole)}`;
  return `$${groupThousands(whole)}.${paddedFraction}`;
}

/**
 * Formats the best-ask minus best-bid spread at the book column's decimals.
 * The spread is a difference, not a venue price, so it is rounded for display
 * rather than snapped to the tick rule.
 */
export function formatOrderBookSpread(spread: number | null, decimals: number): string {
  if (spread === null || !Number.isFinite(spread) || spread < 0) return '-';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(spread);
}
