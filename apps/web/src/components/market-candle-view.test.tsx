import type { Candle, CandleInterval } from '@stackr/models';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { CandleChartBody } from './market-candle-view';
import { StockToFlowBody } from './market-stock-to-flow-view';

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

  it('offers a retry when the read fails', () => {
    const onRetry = vi.fn();
    render(<CandleChartBody {...idle} isError onRetry={onRetry} candles={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});

describe('StockToFlowBody', () => {
  const idle = { isLoading: false, isError: false, onRetry: () => undefined };
  const history = Array.from({ length: 400 }, (_, i) => ({
    timestamp: Date.UTC(2015, 0, 1) + i * 7 * DAY_MS,
    price: 250 * 1.012 ** i,
  }));

  it('draws the price and the dashed model line', () => {
    const { container } = render(<StockToFlowBody {...idle} history={history} />);
    expect(container.querySelector('[data-series="price"]')).not.toBeNull();
    expect(
      container.querySelector('[data-series="model"]')?.getAttribute('stroke-dasharray')
    ).toBeTruthy();
    expect(screen.getByRole('img', { name: /stock-to-flow model/ })).toBeTruthy();
  });

  it('says so when there is no history', () => {
    render(<StockToFlowBody {...idle} history={[]} />);
    expect(screen.getByText('No price history available.')).toBeTruthy();
  });

  it('offers a retry when the read fails', () => {
    const onRetry = vi.fn();
    render(<StockToFlowBody {...idle} isError onRetry={onRetry} history={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
