import { ChainSchema, type Chain, type Price } from '@stackr/models';

/**
 * One synthetic USD price per asset, shared by every invented number in the
 * app: the demo portfolio valuation, the Mock-mode price chart, the mock order
 * book and its depth chart. Keeping them on one source stops a demo from
 * showing three different Bitcoin prices on three screens.
 *
 * A price is seeded from the live market the first time one is fetched in this
 * session; until then (or offline) the fixed table below is used. The first
 * seed per asset is kept for the session so the demo does not drift.
 */
export interface SyntheticQuote {
  usdPrice: number;
  change24h: number;
}

export type SyntheticPriceSeeds = Partial<Record<Chain, SyntheticQuote>>;

export const FIXED_SYNTHETIC_PRICES: Record<Chain, SyntheticQuote> = {
  btc: { usdPrice: 88_420, change24h: 2.34 },
  eth: { usdPrice: 3_180, change24h: 1.68 },
  stx: { usdPrice: 1.84, change24h: 4.15 },
  sol: { usdPrice: 164.5, change24h: -0.92 },
  sui: { usdPrice: 2.45, change24h: 1.12 },
};

export function syntheticQuote(chain: Chain, seeds: SyntheticPriceSeeds = {}): SyntheticQuote {
  return seeds[chain] ?? FIXED_SYNTHETIC_PRICES[chain];
}

export function syntheticUsdPrice(chain: Chain, seeds: SyntheticPriceSeeds = {}): number {
  return syntheticQuote(chain, seeds).usdPrice;
}

/**
 * Add the first usable live quote per chain to the seeds. Chains already
 * seeded keep their price, and zero or non-finite quotes are ignored.
 */
export function mergeSyntheticSeeds(
  seeds: SyntheticPriceSeeds,
  prices: readonly Price[]
): SyntheticPriceSeeds {
  let next = seeds;
  for (const price of prices) {
    if (next[price.chain] !== undefined) continue;
    if (!Number.isFinite(price.usdPrice) || price.usdPrice <= 0) continue;
    const change24h = Number.isFinite(price.change24h) ? price.change24h : 0;
    next = { ...next, [price.chain]: { usdPrice: price.usdPrice, change24h } };
  }
  return next;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Read seeds back from storage. Anything that is not a known chain with a
 * positive, finite price is dropped, so a tampered entry cannot skew the demo.
 */
export function parseSyntheticSeeds(value: unknown): SyntheticPriceSeeds {
  if (!isRecord(value)) return {};
  let seeds: SyntheticPriceSeeds = {};
  for (const [key, quote] of Object.entries(value)) {
    const chain = ChainSchema.safeParse(key);
    if (!chain.success || !isRecord(quote)) continue;
    const { usdPrice, change24h } = quote;
    if (typeof usdPrice !== 'number' || !Number.isFinite(usdPrice) || usdPrice <= 0) continue;
    const change = typeof change24h === 'number' && Number.isFinite(change24h) ? change24h : 0;
    seeds = { ...seeds, [chain.data]: { usdPrice, change24h: change } };
  }
  return seeds;
}
