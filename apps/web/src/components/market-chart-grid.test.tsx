import type { OrderBook } from '@stackr/models';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MarketChartGrid } from './market-chart-grid';

vi.mock('@stackr/charts/react', () => ({
  PriceChart: () => <div>price chart</div>,
  DepthChart: () => <div>depth chart</div>,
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
      quoteCurrency="usd"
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

  it('labels the price chart when prices are synthetic', () => {
    renderGrid({ syntheticChart: true });
    expect(screen.getAllByText('Synthetic data')).toHaveLength(1);
  });

  it('says there is no live feed instead of drawing a book', () => {
    renderGrid({ isCrypto: false, noLiveFeed: true, orderbook: null });
    expect(screen.getByText('No live feed for this asset')).toBeTruthy();
    expect(screen.queryByText(/Order Book/)).toBeNull();
  });
});
