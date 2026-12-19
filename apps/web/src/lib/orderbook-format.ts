/**
 * Chooses decimal precision for perpetual order-book and ticker prices so
 * sub-$100 assets (such as STX, SUI, or HYPE) do not collapse into duplicate
 * 2-decimal rows or a $0.00 spread.
 */
export function perpUsdPriceDecimals(referencePrice: number): number {
  if (!Number.isFinite(referencePrice)) return 2;
  const abs = Math.abs(referencePrice);
  if (abs === 0) return 2;
  if (abs < 0.01) return 6;
  if (abs < 1) return 4;
  if (abs < 100) return 3;
  return 2;
}

/**
 * Formats a USD price or spread with adaptive precision. When a positive
 * `value` (such as a tight spread) would otherwise round to zero at the base
 * precision, decimals expand up to 6 places so the spread stays readable.
 */
export function formatPerpUsdPrice(value: number, referencePrice?: number): string {
  if (!Number.isFinite(value)) return '$0.00';
  const ref =
    referencePrice !== undefined && Number.isFinite(referencePrice) ? referencePrice : value;
  let decimals = perpUsdPriceDecimals(ref);

  const absValue = Math.abs(value);
  if (absValue > 0) {
    while (decimals < 6 && absValue < 0.5 * 10 ** -decimals) {
      decimals += 1;
    }
  }

  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}
