import type { Chain, Price } from '@stackr/models';
import { cleanup, renderHook } from '@testing-library/react';
import { getDefaultStore } from 'jotai';
import { afterEach, expect, it, vi } from 'vitest';

import {
  SYNTHETIC_SEEDS_STORAGE_KEY,
  syntheticPriceSeedsAtom,
  syntheticSeedsRestoredAtom,
  useSyntheticPriceSeeds,
} from './use-synthetic-price-seeds';

const prices = vi.hoisted(() => {
  const requests: Chain[][] = [];
  const state: { data: Price[] | undefined; requests: Chain[][] } = { data: undefined, requests };
  return state;
});

vi.mock('@stackr/queries', () => ({
  usePrices: (chains: Chain[]) => {
    prices.requests.push(chains);
    return { data: chains.length > 0 ? prices.data : undefined };
  },
}));

const store = getDefaultStore();

afterEach(() => {
  cleanup();
  store.set(syntheticPriceSeedsAtom, {});
  store.set(syntheticSeedsRestoredAtom, false);
  window.sessionStorage.clear();
  prices.data = undefined;
  prices.requests.length = 0;
});

it('reuses a quote seeded earlier in the tab instead of asking again', () => {
  window.sessionStorage.setItem(
    SYNTHETIC_SEEDS_STORAGE_KEY,
    JSON.stringify({ btc: { usdPrice: 46_000, change24h: 1 } })
  );
  const { result } = renderHook(() => useSyntheticPriceSeeds(['btc']));
  expect(result.current.btc?.usdPrice).toBe(46_000);
  expect(prices.requests.every((chains) => chains.length === 0)).toBe(true);
});

it('stores the first live quote for the rest of the session', () => {
  prices.data = [
    {
      chain: 'eth',
      usdPrice: 2_500,
      fiatPrice: 2_500,
      currency: 'usd',
      change24h: 2,
      updatedAt: new Date(0).toISOString(),
    },
  ];
  const { result } = renderHook(() => useSyntheticPriceSeeds(['eth']));
  expect(result.current.eth?.usdPrice).toBe(2_500);
  expect(JSON.parse(window.sessionStorage.getItem(SYNTHETIC_SEEDS_STORAGE_KEY) ?? '{}')).toEqual({
    eth: { usdPrice: 2_500, change24h: 2 },
  });
});
