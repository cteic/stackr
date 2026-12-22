import type { OrderBook } from '@stackr/models';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MarketChartGrid } from './market-chart-grid';

vi.mock('@stackr/charts/react', () => ({
  PriceChart: () => <div>price chart</div>,
  DepthChart: () => <div>depth chart</div>,
  RSI_PANE_HEIGHT: 105,
}));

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

  it('still labels synthetic prices when an alternate chart is shown', () => {
    renderGrid({ syntheticChart: true, alternateChart: <div>candles</div> });
    expect(screen.getAllByText('Synthetic data')).toHaveLength(1);
  });

  it('draws the asset list beside the chart when one is given', () => {
    renderGrid({ marketList: <nav aria-label="Asset list">assets</nav> });
    const terminal = screen.getByTestId('market-terminal');
    expect(within(terminal).getByRole('navigation', { name: 'Asset list' })).toBeTruthy();
    expect(terminal.className).toContain('xl:grid-cols-[13rem_minmax(0,1fr)_18rem]');
  });

  it('gives the chart the order book column for an asset with no book', () => {
    renderGrid({ isCrypto: false, orderbook: null, marketList: <div>assets</div> });
    expect(screen.getByTestId('market-terminal').className).toContain(
      'xl:grid-cols-[13rem_minmax(0,1fr)]'
    );
    expect(screen.queryByText(/Order Book/)).toBeNull();
  });

  it('says there is no live feed instead of drawing a book', () => {
    renderGrid({ isCrypto: false, noLiveFeed: true, orderbook: null });
    expect(screen.getByText('No live feed for this asset')).toBeTruthy();
    expect(screen.queryByText(/Order Book/)).toBeNull();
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
