import { toDataPoints } from '@/lib/chart-assets';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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
  function renderWithHistoryEndingDaysAgo(daysAgo: number) {
    const lastDay = Math.floor(Date.now() / DAY_MS) - daysAgo;
    const history = Array.from({ length: 30 }, (_, i) => ({
      timestamp: (lastDay - 29 + i) * DAY_MS,
      price: 47_000 + i,
    }));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json(history))
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MarketStockToFlowView />
      </QueryClientProvider>
    );
  }

  it('labels the headline price as the last close and says when the source is behind', async () => {
    renderWithHistoryEndingDaysAgo(10);
    expect(await screen.findByText(/BTC \/ USD · Last close/)).toBeTruthy();
    expect(
      screen.getByText('The daily price source has no close after this date yet.')
    ).toBeTruthy();
  });

  it('shows no lag note when the last close is from yesterday', async () => {
    renderWithHistoryEndingDaysAgo(1);
    expect(await screen.findByText(/BTC \/ USD · Last close/)).toBeTruthy();
    expect(screen.queryByText(/has no close after this date/)).toBeNull();
  });

  it('shows the stock-to-flow ratio beside the last close', async () => {
    renderWithHistoryEndingDaysAgo(1);
    expect(await screen.findByText(/^\d+\.\d×$/)).toBeTruthy();
  });

  it('says the ratio is not available, with no dash, when no coins were issued', async () => {
    // Before the genesis block nothing was issued, so the ratio is undefined.
    const history = [0, 1].map((i) => ({ timestamp: Date.UTC(2000, 0, 1 + i), price: 1 }));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json(history))
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MarketStockToFlowView />
      </QueryClientProvider>
    );

    const label = await screen.findByText('Stock / annual issuance');
    const value = label.parentElement?.textContent ?? '';
    expect(value).toContain('Not available');
    expect(value).not.toContain('\u2014');
  });

  it('only offers to retry Bitcoin when a healthy comparison has no Bitcoin window', async () => {
    const prices = [
      [Date.UTC(2025, 0, 1), 23],
      [Date.UTC(2025, 0, 2), 24],
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('btc-history')) return new Response('unavailable', { status: 429 });
        return Response.json({ prices });
      })
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MarketStockToFlowView />
      </QueryClientProvider>
    );
    await screen.findByRole('button', { name: 'Retry' });
    fireEvent.click(screen.getByRole('button', { name: 'ETH' }));
    await vi.waitFor(() => expect(screen.queryByText(/Loading comparison prices/)).toBeNull());
    expect(screen.queryByRole('button', { name: 'Retry ETH' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });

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
  function divisor(url: string) {
    if (url.includes('ethereum')) return 20;
    if (url.includes('solana')) return 400;
    return 10000;
  }
  const fetchMock = vi.fn((url: string) =>
    Promise.resolve(
      Response.json(
        url.includes('btc-history')
          ? history
          : { prices: history.slice(-365).map((p) => [p.timestamp, p.price / divisor(url)]) }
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
  const chart = within(screen.getByRole('region', { name: 'Scroll price chart' }));
  for (const label of ['BTC', 'S/F', 'STX', 'ETH', 'SOL'])
    expect(chart.getByText(label)).toBeTruthy();
  const graph = chart.getByRole('img');
  fireEvent.mouseMove(graph, { clientX: 10000 });
  for (const reading of ['STX $6.54', 'ETH $3.27K', 'SOL $163'])
    expect(chart.getByText(reading)).toBeTruthy();
  fireEvent.mouseLeave(graph);
  expect(screen.getByText(/4 Feb 2025 – 4 Feb 2026/)).toBeTruthy();
  expect(screen.getByRole('button', { name: '1Y' }).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'STX' }));
  expect(container.querySelector('[data-series="stx"]')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'All' }));
  expect(container.querySelectorAll('[data-series]')).toHaveLength(2);
  expect(screen.getByText(/1 Jan 2025 – 4 Feb 2026/)).toBeTruthy();
  expect(chart.queryByText('ETH')).toBeNull();
});
