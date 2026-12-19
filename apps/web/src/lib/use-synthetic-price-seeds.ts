import type { Chain } from '@stackr/models';
import { usePrices } from '@stackr/queries';
import { atom, useAtom } from 'jotai';
import { useEffect } from 'react';

import { mergeSyntheticSeeds, type SyntheticPriceSeeds } from './synthetic-prices';

export const syntheticPriceSeedsAtom = atom<SyntheticPriceSeeds>({});

/**
 * Fetch live USD quotes for `chains` (a price lookup only, no addresses) and
 * seed the synthetic prices with them. Returns the current seeds. A failed or
 * pending fetch leaves the fixed table in place.
 */
export function useSyntheticPriceSeeds(chains: readonly Chain[]): SyntheticPriceSeeds {
  const [seeds, setSeeds] = useAtom(syntheticPriceSeedsAtom);
  const missing = chains.filter((chain) => seeds[chain] === undefined);
  const { data } = usePrices([...new Set(missing)], 'usd');

  useEffect(() => {
    if (!data || data.length === 0) return;
    setSeeds((current) => mergeSyntheticSeeds(current, data));
  }, [data, setSeeds]);

  return seeds;
}
