import { DEFAULT_MODULE_ORDER, supportedModules, type MarketModuleId } from '@/lib/market-layout';
import type { OrderBook } from '@stackr/models';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MarketChartGrid, moduleSpan } from './market-chart-grid';

vi.mock('@stackr/charts/react', () => ({
  PriceChart: () => <div>price chart</div>,
  DepthChart: () => <div>depth chart</div>,
  RSI_PANE_HEIGHT: 105,
}));
vi.mock('next/dynamic', () => ({
  default: () =>
    function LazyChart() {
      return <div>lazy chart</div>;
    },
}));

const BTC_MODULES = supportedModules(
  { kind: 'crypto', chain: 'btc', label: 'Bitcoin (BTC)' },
  { hasBook: true, noLiveFeed: false }
);

const BOOK: OrderBook = {
  pair: 'BTC/USD',
  bids: [{ price: 99, amount: 1, cumulativeAmount: 1 }],
  asks: [{ price: 101, amount: 1, cumulativeAmount: 1 }],
  updatedAt: '2026-01-01T00:00:00Z',
};

function renderGrid(props: Partial<Parameters<typeof MarketChartGrid>[0]> = {}) {
  return render(
    <MarketChartGrid
      chart={{
        isLoading: false,
        isError: false,
        onRetry: () => {},
        points: [
          { x: 1, y: 1 },
          { x: 2, y: 2 },
        ],
        studies: {},
        currency: 'usd',
        rangeDays: 7,
      }}
      selection={{ bollinger: false, ema: false, rsi: false }}
      onToggle={() => {}}
      isCrypto
      assetLabel="Bitcoin (BTC)"
      pair="BTC/USD"
      orderbook={BOOK}
      modules={BTC_MODULES}
      order={DEFAULT_MODULE_ORDER}
      onOrderChange={() => {}}
      {...props}
    />
  );
}

afterEach(() => cleanup());

describe('MarketChartGrid synthetic labels', () => {
  it('shows no synthetic badge for live data', () => {
    renderGrid();
    expect(screen.queryByText('Synthetic data')).toBeNull();
  });

  it('labels the depth chart and order book when the book is synthetic', () => {
    renderGrid({ syntheticBook: true });
    const depth = screen.getByRole('region', { name: /Depth Chart/ });
    expect(within(depth).getByText('Synthetic data')).toBeTruthy();
    expect(screen.getAllByText('Synthetic data')).toHaveLength(2);
  });

  it('names USD as the unit of the depth chart and the order book', () => {
    renderGrid({ syntheticBook: true, syntheticChart: true });
    const depth = screen.getByRole('region', { name: /Depth Chart/ });
    expect(within(depth).getByText('Prices in USD')).toBeTruthy();
    expect(screen.getByText('Price (USD)')).toBeTruthy();
  });

  it('labels the price chart when prices are synthetic', () => {
    renderGrid({ syntheticChart: true });
    expect(screen.getAllByText('Synthetic data')).toHaveLength(1);
  });

  it('puts the price chart badge in the indicator row, not the header with the price', () => {
    renderGrid({ syntheticChart: true });
    const indicatorRow = screen.getByRole('group', { name: 'Chart indicators' }).parentElement;
    if (!indicatorRow) throw new Error('indicator group has no parent row');
    expect(within(indicatorRow).getByText('Synthetic data')).toBeTruthy();
  });

  it('labels only the price module when prices are synthetic, not the candles', () => {
    renderGrid({ syntheticChart: true });
    const candles = screen.getByRole('region', { name: 'Heikin Ashi' });
    expect(within(candles).queryByText('Synthetic data')).toBeNull();
    expect(screen.getAllByText('Synthetic data')).toHaveLength(1);
  });

  it('says there is no live feed instead of drawing a book', () => {
    renderGrid({
      isCrypto: false,
      noLiveFeed: true,
      orderbook: null,
      modules: supportedModules(
        {
          kind: 'tokenized',
          symbol: 'ZZZQx',
          label: 'ZZZQx',
          wsPair: 'ZZZQx/USD',
          midPrice: null,
          liveFeed: false,
        },
        { hasBook: false, noLiveFeed: true }
      ),
    });
    expect(screen.getByText('No live feed for this asset')).toBeTruthy();
    expect(screen.queryByText('Price (USD)')).toBeNull();
    expect(screen.queryByRole('region', { name: /Depth Chart/ })).toBeNull();
  });
});

describe('MarketChartGrid thin live book', () => {
  const thinBook: OrderBook = {
    pair: 'VTx/USD',
    bids: [
      { price: 148, amount: 2, cumulativeAmount: 2 },
      { price: 137.23, amount: 0.1457, cumulativeAmount: 2.1457 },
    ],
    asks: [],
    updatedAt: '2026-12-19T00:00:00Z',
  };
  const deepBook: OrderBook = {
    pair: 'BTC/USD',
    bids: [99, 98, 97].map((price, i) => ({ price, amount: 1, cumulativeAmount: i + 1 })),
    asks: [101, 102, 103].map((price, i) => ({ price, amount: 1, cumulativeAmount: i + 1 })),
    updatedAt: '2026-12-19T00:00:00Z',
  };
  const note = 'Thin order book: the venue has few resting orders right now.';

  it('notes a thin live book on the depth chart and the book, and names the empty side', () => {
    renderGrid({ orderbook: thinBook, pair: 'VTx/USD' });
    const depth = screen.getByRole('region', { name: /Depth Chart/ });
    expect(within(depth).getByText(note)).toBeTruthy();
    expect(screen.getAllByText(note)).toHaveLength(2);
    expect(screen.getByText('No asks right now')).toBeTruthy();
    expect(screen.queryByText('No bids right now')).toBeNull();
  });

  it('shows no thin note for a deep book or a synthetic one', () => {
    renderGrid({ orderbook: deepBook });
    expect(screen.queryByText(note)).toBeNull();
    cleanup();
    renderGrid({ orderbook: thinBook, syntheticBook: true });
    expect(screen.queryByText(note)).toBeNull();
  });
});

function moduleNames() {
  const modules = screen.getByTestId('market-terminal').querySelectorAll('[data-module]');
  return Array.from(modules, (element) => element.getAttribute('data-module'));
}

describe('MarketChartGrid modules', () => {
  it('shows every module bitcoin supports, at once, in the given order', () => {
    renderGrid();
    expect(moduleNames()).toEqual(['price', 'book', 'depth', 'candles', 'stock-to-flow']);
    expect(screen.queryByRole('group', { name: 'Chart view' })).toBeNull();
    for (const name of [/Price/, /Order Book/, /Depth Chart/, 'Heikin Ashi', 'Stock-to-Flow'])
      expect(screen.getByRole('region', { name })).toBeTruthy();
  });

  it('shows a stock its price module alone', () => {
    renderGrid({
      isCrypto: false,
      orderbook: null,
      modules: supportedModules(
        { kind: 'stock', symbol: 'AAPL', label: 'AAPL' },
        { hasBook: false, noLiveFeed: false }
      ),
    });
    expect(moduleNames()).toEqual(['price']);
  });

  it('moves a module with the keyboard buttons and announces where it went', () => {
    const onOrderChange = vi.fn();
    renderGrid({ onOrderChange });
    expect(screen.getByRole('button', { name: 'Move Price chart earlier' })).toHaveProperty(
      'disabled',
      true
    );
    fireEvent.click(screen.getByRole('button', { name: 'Move Price chart later' }));
    expect(onOrderChange).toHaveBeenCalledWith([
      'book',
      'price',
      'depth',
      'candles',
      'stock-to-flow',
    ]);
    expect(screen.getByRole('status').textContent).toBe('Price chart moved to position 2 of 5');
  });

  it('skips modules the asset does not show when moving', () => {
    const onOrderChange = vi.fn();
    renderGrid({
      onOrderChange,
      modules: supportedModules(
        { kind: 'crypto', chain: 'eth', label: 'Ethereum (ETH)' },
        { hasBook: true, noLiveFeed: false }
      ),
      order: ['price', 'stock-to-flow', 'book', 'depth', 'candles'],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Move Price chart later' }));
    expect(onOrderChange).toHaveBeenCalledWith([
      'book',
      'stock-to-flow',
      'price',
      'depth',
      'candles',
    ]);
  });
});

describe('MarketChartGrid no-op moves', () => {
  it('neither saves nor announces a module dropped on itself', () => {
    const onOrderChange = vi.fn();
    renderGrid({ onOrderChange });
    const price = screen.getByRole('region', { name: /Price/ });
    fireEvent.drop(price, {
      dataTransfer: { getData: () => 'price', types: ['application/x-stackr-module'] },
    });
    expect(onOrderChange).not.toHaveBeenCalled();
    expect(screen.getByRole('status').textContent).toBe('');
  });
  it('saves and announces a drop that changes the order', () => {
    const onOrderChange = vi.fn();
    renderGrid({ onOrderChange });
    fireEvent.drop(screen.getByRole('region', { name: /Price/ }), {
      dataTransfer: { getData: () => 'depth', types: ['application/x-stackr-module'] },
    });
    expect(onOrderChange).toHaveBeenCalledWith([
      'depth',
      'price',
      'book',
      'candles',
      'stock-to-flow',
    ]);
    expect(screen.getByRole('status').textContent).toBe('Depth chart moved to position 1 of 5');
  });
});

describe('moduleSpan', () => {
  const sets: Record<string, MarketModuleId[]> = {
    stock: ['price'],
    'no feed': ['price', 'book', 'candles'],
    'crypto or fund': ['price', 'book', 'depth', 'candles'],
    bitcoin: ['price', 'book', 'depth', 'candles', 'stock-to-flow'],
  };

  function area(id: MarketModuleId, shown: ReadonlySet<MarketModuleId>) {
    const span = moduleSpan(id, shown);
    const cols = Number(/col-span-(\d+)/.exec(span)?.[1]);
    const rows = Number(/row-span-(\d+)/.exec(span)?.[1]);
    return cols * rows;
  }

  it.each(Object.entries(sets))('fills whole rows for a %s', (_, ids) => {
    const shown = new Set(ids);
    const cells = ids.reduce((total, id) => total + area(id, shown), 0);
    expect(cells % 12).toBe(0);
  });
});
