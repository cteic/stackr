import type { Price } from '@stackr/models';

/**
 * The 24h change of a quote, or null when the source sent none. A missing
 * change arrives as 0 with `change24hMissing`, and must never show as a live
 * 0%. A real zero has no marker and stays 0.
 */
export function knownChange24h(
  price: Pick<Price, 'change24h' | 'change24hMissing'>
): number | null {
  return price.change24hMissing === true ? null : price.change24h;
}
