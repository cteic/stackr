import type * as ChartAssetsModule from '@/lib/chart-assets';
import { holdingsAtom } from '@/lib/holdings-store';
import { currencyAtom } from '@/lib/settings-store';
import { FIXED_SYNTHETIC_PRICES } from '@/lib/synthetic-prices';
import {
  syntheticPriceSeedsAtom,
  syntheticSeedsRestoredAtom,
} from '@/lib/use-synthetic-price-seeds';
import type { Price } from '@stackr/models';
import { formatFiat } from '@stackr/services';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { getDefaultStore } from 'jotai';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import MarketsPage from './page';

const REAL_PRICE = 43_210;

const stockSymbols = vi.hoisted((): string[] => []);
const orderbookRequests = vi.hoisted((): { pair: string; midPrice?: number }[] => []);

const livePrices = vi.hoisted((): { data: Price[] | undefined } => ({ data: undefined }));
const priceRequests = vi.hoisted((): { chains: string[]; currency?: string }[] => []);

const assetOverride = vi.hoisted(() => {
  const state: { options: ChartAssetsModule.ChartAsset[] | null } = { options: null };
  return state;
});

vi.mock('@/components/header', () => ({ Header: () => null }));
vi.mock('@/components/market-chart-grid', () => ({
  MarketChartGrid: ({
    isCrypto,
    chart,
    syntheticChart,
    syntheticBook,
    noLiveFeed,
    marketList,
    rangeControls,
  }: {
    isCrypto: boolean;
    chart: { currency: string };
    syntheticChart?: boolean;
    syntheticBook?: boolean;
    noLiveFeed?: boolean;
    marketList?: React.ReactNode;
    rangeControls?: React.ReactNode;
  }) => (
    <>
      {marketList}
      {rangeControls}
      <output aria-label="Chart currency">{chart.currency}</output>
      <output aria-label="Flags">
        {JSON.stringify({ isCrypto, syntheticChart, syntheticBook, noLiveFeed })}
      </output>
    </>
  ),
}));
vi.mock('@/lib/chart-assets', async (importOriginal) => {
  const actual = await importOriginal<typeof ChartAssetsModule>();
  return {
    ...actual,
    buildAssetOptions: (input: Parameters<typeof actual.buildAssetOptions>[0]) =>
      assetOverride.options ?? actual.buildAssetOptions(input),
  };
});
vi.mock('@stackr/queries', () => ({
  usePrices: (chains: string[], currency?: string) => {
    priceRequests.push({ chains, currency });
    return livePrices;
  },
  useLiveTicks: () => [],
  useOrderbook: (options: { pair: string; midPrice?: number }) => {
    orderbookRequests.push(options);
    return { orderbook: null };
  },
  usePriceHistory: () => ({
    data: [
      { timestamp: 1_765_000_000_000, price: REAL_PRICE },
      { timestamp: 1_765_000_060_000, price: REAL_PRICE },
    ],
  }),
  useStockPriceHistory: (symbol: string) => {
    stockSymbols.push(symbol);
    return { data: undefined };
  },
}));

function lastPrice() {
  return screen.getByTestId('last-price').textContent;
}

function flags() {
  return JSON.parse(screen.getByLabelText('Flags').textContent ?? '{}');
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  priceRequests.length = 0;
  vi.useRealTimers();
  assetOverride.options = null;
  stockSymbols.length = 0;
  orderbookRequests.length = 0;
  livePrices.data = undefined;
  getDefaultStore().set(holdingsAtom, []);
  getDefaultStore().set(currencyAtom, 'usd');
  getDefaultStore().set(syntheticPriceSeedsAtom, {});
  getDefaultStore().set(syntheticSeedsRestoredAtom, false);
  window.sessionStorage.clear();
});

it('keeps real prices when the order book falls back, and invents them only on request', () => {
  render(<MarketsPage />);
  act(() => vi.advanceTimersByTime(10_000));
  expect(screen.getByRole('button', { name: 'Mock' })).toBeTruthy();
  expect(lastPrice()).toBe(formatFiat(REAL_PRICE, 'usd'));

  fireEvent.click(screen.getByRole('button', { name: 'Mock' }));
  fireEvent.click(screen.getByRole('button', { name: 'Live' }));
  expect(lastPrice()).not.toBe(formatFiat(REAL_PRICE, 'usd'));
});

it('labels the book as synthetic after the live feed falls back, and the chart only on request', () => {
  render(<MarketsPage />);
  expect(flags()).toMatchObject({ syntheticChart: false, syntheticBook: false });

  act(() => vi.advanceTimersByTime(10_000));
  expect(flags()).toMatchObject({ syntheticChart: false, syntheticBook: true });

  fireEvent.click(screen.getByRole('button', { name: 'Mock' }));
  expect(flags()).toMatchObject({ syntheticChart: false, syntheticBook: false });

  fireEvent.click(screen.getByRole('button', { name: 'Live' }));
  expect(flags()).toMatchObject({ syntheticChart: true, syntheticBook: true });
});

it('shows no live feed instead of a mock book for an xStock outside the curated list', () => {
  assetOverride.options = [
    {
      kind: 'tokenized',
      symbol: 'ZZZQx',
      label: 'ZZZQx',
      wsPair: 'ZZZQx/USD',
      midPrice: null,
      liveFeed: false,
    },
  ];
  render(<MarketsPage />);
  expect(flags()).toMatchObject({ isCrypto: false, noLiveFeed: true, syntheticBook: false });
  expect(orderbookRequests.some((request) => request.pair === 'ZZZQx/USD')).toBe(false);
  expect(orderbookRequests.some((request) => request.midPrice === 100)).toBe(false);
  expect(screen.queryByRole('button', { name: 'Live' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Mock' })).toBeNull();
});

it('starts a newly picked asset live, so a synthetic choice never strands an asset with no feed', () => {
  assetOverride.options = [{ kind: 'crypto', chain: 'btc', label: 'Bitcoin (BTC)' }];
  render(<MarketsPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Live' }));
  expect(flags()).toMatchObject({ syntheticChart: true });

  assetOverride.options = [
    {
      kind: 'tokenized',
      symbol: 'ZZZQx',
      label: 'ZZZQx',
      wsPair: 'ZZZQx/USD',
      midPrice: null,
      liveFeed: false,
    },
  ];
  stockSymbols.length = 0;
  act(() => {
    getDefaultStore().set(holdingsAtom, [
      {
        id: crypto.randomUUID(),
        type: 'stock',
        symbol: 'ZZZQx',
        name: 'ZZZQx',
        shares: 1,
        createdAt: new Date(0).toISOString(),
      },
    ]);
  });

  expect(flags()).toMatchObject({ noLiveFeed: true, syntheticChart: false });
  expect(stockSymbols.at(-1)).toBe('ZZZQx');
});

it('prices the synthetic chart and the mock book from the fixed table before any live quote', () => {
  assetOverride.options = [{ kind: 'crypto', chain: 'btc', label: 'Bitcoin (BTC)' }];
  render(<MarketsPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Live' }));
  const fixed = FIXED_SYNTHETIC_PRICES.btc.usdPrice;
  expect(lastPrice()).toBe(formatFiat(fixed, 'usd'));
  expect(orderbookRequests.at(-1)?.midPrice).toBe(fixed);
});

it('seeds the synthetic chart and the mock book from the live price once it loads', () => {
  assetOverride.options = [{ kind: 'crypto', chain: 'btc', label: 'Bitcoin (BTC)' }];
  livePrices.data = [
    {
      chain: 'btc',
      usdPrice: 46_612.5,
      fiatPrice: 46_612.5,
      currency: 'usd',
      change24h: 0.4,
      updatedAt: new Date(0).toISOString(),
    },
  ];
  render(<MarketsPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Live' }));
  expect(lastPrice()).toBe(formatFiat(46_612.5, 'usd'));
  expect(orderbookRequests.at(-1)?.midPrice).toBe(46_612.5);
});

it('draws the synthetic chart in USD, the unit of the mock book and depth chart', () => {
  assetOverride.options = [{ kind: 'crypto', chain: 'btc', label: 'Bitcoin (BTC)' }];
  getDefaultStore().set(currencyAtom, 'eur');
  render(<MarketsPage />);
  expect(lastPrice()).toBe(formatFiat(REAL_PRICE, 'eur'));

  fireEvent.click(screen.getByRole('button', { name: 'Live' }));
  const fixed = FIXED_SYNTHETIC_PRICES.btc.usdPrice;
  expect(screen.getByLabelText('Chart currency').textContent).toBe('usd');
  expect(lastPrice()).toBe(formatFiat(fixed, 'usd'));
  expect(orderbookRequests.at(-1)?.midPrice).toBe(fixed);
});

/** Report every media query as matching, as on a wide screen. */
function wideScreen() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: true,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

it('does not mount the asset rail or request its quotes on a narrow screen', () => {
  getDefaultStore().set(currencyAtom, 'eur');
  render(<MarketsPage />);
  expect(screen.queryByRole('heading', { name: 'Assets' })).toBeNull();
  // The synthetic seeds ask in USD; only the rail asks in the display currency.
  expect(priceRequests.some((request) => request.currency === 'eur')).toBe(false);
});

it('lists every asset beside the chart and switches the chart to the one clicked', () => {
  wideScreen();
  livePrices.data = [
    {
      chain: 'eth',
      usdPrice: 3_100,
      fiatPrice: 3_100,
      currency: 'usd',
      change24h: -1.5,
      updatedAt: new Date(0).toISOString(),
    },
  ];
  render(<MarketsPage />);
  const list = screen.getByRole('heading', { name: 'Assets' }).parentElement;
  if (!list) throw new Error('asset list has no panel');
  const bitcoin = within(list).getByRole('button', { name: /Bitcoin \(BTC\)/ });
  expect(bitcoin.getAttribute('aria-pressed')).toBe('true');

  const ethereum = within(list).getByRole('button', { name: /Ethereum \(ETH\)/ });
  expect(ethereum.textContent).toContain(formatFiat(3_100, 'usd'));
  expect(ethereum.textContent).toContain('-1.50%');
  fireEvent.click(ethereum);
  expect(ethereum.getAttribute('aria-pressed')).toBe('true');
  expect(bitcoin.getAttribute('aria-pressed')).toBe('false');
  expect(screen.getByRole('combobox', { name: 'Asset' }).textContent).toBe('Ethereum (ETH)');
});

it('shows the last price and its change over the chosen range in the top bar', () => {
  render(<MarketsPage />);
  expect(lastPrice()).toBe(formatFiat(REAL_PRICE, 'usd'));
  expect(screen.getByText('Change over 7D')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '30D' }));
  expect(screen.getByText('Change over 30D')).toBeTruthy();
});
