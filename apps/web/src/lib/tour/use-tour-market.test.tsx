import type { Chain, Currency, Price } from '@stackr/models';
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { SAMPLE_PRICES } from './tour-model';
import { useTourPrices, useTourView } from './use-tour-market';

const lookup = vi.hoisted(() => {
  const state: {
    data: unknown;
    isError: boolean;
    requests: Array<{ chains: Chain[]; currency: Currency }>;
  } = { data: undefined, isError: false, requests: [] };
  return state;
});

vi.mock('@stackr/queries', () => ({
  usePrices: (chains: Chain[], currency: Currency) => {
    lookup.requests.push({ chains, currency });
    return { data: lookup.data, isError: lookup.isError };
  },
  usePriceHistory: () => ({ data: undefined, isError: false }),
}));

vi.mock('@stackr/services', () => ({
  createKrakenOrderBookWs: () => ({ close: () => undefined }),
}));

afterEach(() => {
  cleanup();
  lookup.data = undefined;
  lookup.isError = false;
  lookup.requests.length = 0;
});

function price(chain: Chain, fiatPrice: number): Price {
  return {
    chain,
    usdPrice: fiatPrice,
    fiatPrice,
    currency: 'eur',
    change24h: 3,
    updatedAt: new Date(0).toISOString(),
  };
}

it('asks for EUR prices of the two tour coins and nothing else', () => {
  renderHook(() => useTourPrices());
  expect(lookup.requests[0]).toEqual({ chains: ['btc', 'stx'], currency: 'eur' });
});

it('shows the sample while the lookup is pending', () => {
  const { result } = renderHook(() => useTourPrices());
  expect(result.current).toEqual({ prices: SAMPLE_PRICES, status: 'pending' });
});

it('uses the live quote once it arrives, and every figure follows it', () => {
  lookup.data = [price('btc', 90_000), price('stx', 0.5)];
  const { result } = renderHook(() => useTourView());
  expect(result.current.priceStatus).toBe('live');
  expect(result.current.prices.btcMicroEur).toBe(90_000_000_000);
  expect(result.current.total).toBe('€137,500');
  expect(result.current.holdings[1]?.changePercent).toBe(3);
});

it('falls back to the sample, marked as failed, when the lookup fails', () => {
  lookup.isError = true;
  const { result } = renderHook(() => useTourView());
  expect(result.current.priceStatus).toBe('failed');
  expect(result.current.total).toBe('€136,200');
});

it('treats an answer with a zero price as a failed lookup, not a live one', () => {
  lookup.data = [price('btc', 0), price('stx', 0.5)];
  const { result } = renderHook(() => useTourPrices());
  expect(result.current).toEqual({ prices: SAMPLE_PRICES, status: 'failed' });
});
