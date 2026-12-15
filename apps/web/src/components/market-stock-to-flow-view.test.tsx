import { toDataPoints } from '@/lib/chart-assets';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { MarketStockToFlowView, StockToFlowBody } from './market-stock-to-flow-view';

const DAY_MS = 86_400_000;

beforeAll(() => {
  // jsdom has no ResizeObserver, which the charts use to track their width.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    }
  );
});

afterEach(cleanup);

describe('StockToFlowBody', () => {
  const idle = { isLoading: false, isError: false, onRetry: () => undefined };
  const history = Array.from({ length: 400 }, (_, i) => ({
    timestamp: Date.UTC(2015, 0, 1) + i * 7 * DAY_MS,
    price: 250 * 1.012 ** i,
  }));

  it('draws the price and the dashed model line', () => {
    const { container } = render(<StockToFlowBody {...idle} prices={toDataPoints(history)} />);
    expect(container.querySelector('[data-series="price"]')).not.toBeNull();
    expect(
      container.querySelector('[data-series="model"]')?.getAttribute('stroke-dasharray')
    ).toBeTruthy();
    expect(screen.getByRole('img', { name: /stock-to-flow model/ })).toBeTruthy();
  });

  it('names the compared coin and keeps the model and both USD series in the legend', () => {
    const prices = toDataPoints(history);
    const overlays = [{ key: 'eth', label: 'ETH', data: prices.slice(-30), color: '#123456' }];
    render(<StockToFlowBody {...idle} prices={prices} overlays={overlays} shortRange />);
    expect(screen.getByRole('img', { name: /stock-to-flow model, ETH/ })).toBeTruthy();
    for (const name of ['BTC', 'S/F', 'ETH']) expect(screen.getByText(name)).toBeTruthy();
  });

  it('says so when there is no history', () => {
    render(<StockToFlowBody {...idle} prices={[]} />);
    expect(screen.getByText('No price history available.')).toBeTruthy();
  });
});

describe('MarketStockToFlowView', () => {
  it('shows the chart after Retry recovers from a failed read', async () => {
    const history = Array.from({ length: 200 }, (_, i) => ({
      timestamp: Date.UTC(2015, 0, 1) + i * 7 * DAY_MS,
      price: 250 * 1.012 ** i,
    }));
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response('slow down', { status: 429 }))
        .mockResolvedValue(Response.json(history))
    );
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <MarketStockToFlowView />
      </QueryClientProvider>
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));

    await vi.waitFor(() => {
      expect(container.querySelector('[data-series="model"]')).not.toBeNull();
    });
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });
});
