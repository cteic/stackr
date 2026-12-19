import type { Chain } from '@stackr/models';
import { usePrices } from '@stackr/queries';
import { atom, useAtom } from 'jotai';
import { useEffect } from 'react';

import {
  mergeSyntheticSeeds,
  parseSyntheticSeeds,
  type SyntheticPriceSeeds,
} from './synthetic-prices';

/** Session storage key: seeds last for the browser tab, not across visits. */
export const SYNTHETIC_SEEDS_STORAGE_KEY = 'stackr.synthetic-prices.v1';

export const syntheticPriceSeedsAtom = atom<SyntheticPriceSeeds>({});
export const syntheticSeedsRestoredAtom = atom(false);

function readStoredSeeds(): SyntheticPriceSeeds {
  try {
    const raw = window.sessionStorage.getItem(SYNTHETIC_SEEDS_STORAGE_KEY);
    return raw ? parseSyntheticSeeds(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

function storeSeeds(seeds: SyntheticPriceSeeds) {
  try {
    window.sessionStorage.setItem(SYNTHETIC_SEEDS_STORAGE_KEY, JSON.stringify(seeds));
  } catch {
    // Storage can be full or blocked; the seeds still live in memory.
  }
}

/**
 * Fetch live USD quotes for `chains` (a price lookup only, no addresses) and
 * seed the synthetic prices with them. Returns the current seeds. A failed or
 * pending fetch leaves the fixed table in place. Seeds are kept for the tab's
 * session, so a reload or a new page does not ask for the same quote again.
 */
export function useSyntheticPriceSeeds(chains: readonly Chain[]): SyntheticPriceSeeds {
  const [seeds, setSeeds] = useAtom(syntheticPriceSeedsAtom);
  const [restored, setRestored] = useAtom(syntheticSeedsRestoredAtom);

  useEffect(() => {
    if (restored) return;
    const stored = readStoredSeeds();
    setSeeds((current) => ({ ...stored, ...current }));
    setRestored(true);
  }, [restored, setRestored, setSeeds]);

  const missing = restored ? chains.filter((chain) => seeds[chain] === undefined) : [];
  const { data } = usePrices([...new Set(missing)], 'usd');

  useEffect(() => {
    if (!data || data.length === 0) return;
    setSeeds((current) => {
      const next = mergeSyntheticSeeds(current, data);
      if (next !== current) storeSeeds(next);
      return next;
    });
  }, [data, setSeeds]);

  return seeds;
}
