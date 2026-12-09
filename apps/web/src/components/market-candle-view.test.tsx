import type { Candle, CandleInterval } from '@stackr/models';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { CandleChartBody, MarketCandleView } from './market-candle-view';

const DAY_MS = 86_400_000;

function waveCandles(count: number): Candle[] {
  return Array.from({ length: count }, (_, i) => {
    const mid = 60_000 + 4_000 * Math.sin(i / 9);
    return {
      time: Date.UTC(2026, 0, 1) + i * DAY_MS,
      open: mid - 150,
      high: mid + 400,
      low: mid - 400,
      close: mid + 150,
    };
  });
}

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

describe('CandleChartBody', () => {
  const interval: CandleInterval = '1d';
  const idle = { isLoading: false, isError: false, onRetry: () => undefined, interval };

  it('draws the last 120 candles with an accelerator pane and a DMI pane', () => {
    const { container } = render(<CandleChartBody {...idle} candles={waveCandles(200)} />);
    const accelerator = container.querySelector('[data-pane="accelerator"]');
    expect(accelerator?.querySelectorAll('rect')).toHaveLength(120);
    expect(container.querySelector('[data-pane="dmi"]')).not.toBeNull();
    expect(container.querySelector('[data-pane="rsi"]')).toBeNull();
    // 120 candle bodies plus 120 accelerator bars
    expect(container.querySelectorAll('rect')).toHaveLength(240);
  });

  it('says so when there is too little history for the indicators', () => {
    render(<CandleChartBody {...idle} candles={waveCandles(20)} />);
    expect(screen.getByText('Not enough candle history for this interval.')).toBeTruthy();
  });
});

describe('MarketCandleView', () => {
  it('shows the chart after Retry recovers from a failed read', async () => {
    const rows = waveCandles(60).map((candle) => [
      candle.time / 1000,
      String(candle.open),
      String(candle.high),
      String(candle.low),
      String(candle.close),
      '0',
      '1',
      1,
    ]);
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response('slow down', { status: 429 }))
        .mockResolvedValue(Response.json({ error: [], result: { XBTUSD: rows, last: 0 } }))
    );
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <MarketCandleView chain="btc" />
      </QueryClientProvider>
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));

    await vi.waitFor(() => {
      expect(container.querySelector('[data-pane="accelerator"]')).not.toBeNull();
    });
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });
});
