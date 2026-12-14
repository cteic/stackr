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

it('compares all three USD prices against BTC and the model and restores full history', async () => {
  const history = Array.from({ length: 400 }, (_, i) => ({
    timestamp: Date.UTC(2025, 0, 1) + i * DAY_MS,
    price: 65000 + i,
  }));
  const fetchMock = vi.fn((url: string) =>
    Promise.resolve(
      Response.json(
        url.includes('btc-history')
          ? history
          : { prices: history.slice(-365).map((p) => [p.timestamp, p.price / 10000]) }
      )
    )
  );
  vi.stubGlobal('fetch', fetchMock);
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <MarketStockToFlowView />
    </QueryClientProvider>
  );
  await screen.findByRole('img', { name: /stock-to-flow model/ });
  for (const name of ['STX', 'ETH', 'SOL']) fireEvent.click(screen.getByRole('button', { name }));
  await vi.waitFor(() => expect(container.querySelectorAll('[data-series]')).toHaveLength(5));
  expect(screen.getByRole('button', { name: '1Y' }).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'STX' }));
  expect(container.querySelector('[data-series="stx"]')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'All' }));
  expect(container.querySelectorAll('[data-series]')).toHaveLength(2);
});
