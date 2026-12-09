import type { Candle, CandleInterval } from '@stackr/models';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { CandleChartBody } from './market-candle-view';

const DAY_MS = 86_400_000;

function waveCandles(count: number): Candle[] {
  return Array.from({ length: count }, (_, i) => {
    const mid = 60_000 + 4_000 * Math.sin(i / 9);
    return {
      time: Date.UTC(2026, 0, 1) + i * DAY_MS,
      open: mid - 150,
      high: mid + 400,
      low: mid - 400,
      close: mid + (i % 4 === 0 ? -200 : 150),
      volume: 10 + (i % 7),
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
  const idle = {
    isLoading: false,
    isError: false,
    onRetry: () => undefined,
    interval,
    title: 'BTC/USD · Heikin Ashi',
  };

  it('draws the latest 120 candles with bands, volume, awesome and RSI panes', () => {
    const { container } = render(<CandleChartBody {...idle} candles={waveCandles(200)} />);
    expect(container.querySelectorAll('[data-layer="candles"] rect')).toHaveLength(120);
    expect(container.querySelector('[data-layer="bollinger"]')).not.toBeNull();
    for (const pane of ['volume', 'awesome', 'rsi']) {
      expect(container.querySelector(`[data-pane="${pane}"]`)).not.toBeNull();
    }
    expect(screen.getByText('BTC/USD · Heikin Ashi')).toBeTruthy();
  });

  it('offers zoom controls', () => {
    render(<CandleChartBody {...idle} candles={waveCandles(200)} />);
    for (const name of ['Zoom in', 'Zoom out', 'Back to latest']) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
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
