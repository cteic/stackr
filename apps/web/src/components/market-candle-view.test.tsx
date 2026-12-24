import { readFileSync } from 'node:fs';
import path from 'node:path';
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

  it('keeps the chart height while loading, on an error and with too little history', () => {
    const loading = render(<CandleChartBody {...idle} isLoading candles={[]} />);
    expect(loading.container.firstElementChild?.getAttribute('style')).toContain('height: 600px');
    loading.unmount();

    const failed = render(<CandleChartBody {...idle} isError candles={[]} />);
    expect(failed.container.firstElementChild?.getAttribute('style')).toContain('height: 600px');
    failed.unmount();

    const short = render(<CandleChartBody {...idle} candles={[]} height={420} />);
    expect(short.container.firstElementChild?.getAttribute('style')).toContain('height: 420px');
  });

  it('draws the latest 120 candles with bands, volume, awesome and RSI panes', () => {
    const { container } = render(<CandleChartBody {...idle} candles={waveCandles(200)} />);
    expect(container.querySelectorAll('[data-layer="candles"] rect')).toHaveLength(120);
    expect(container.querySelector('[data-layer="bollinger"] path')?.getAttribute('d')).toMatch(
      /^M[\d.-]+,[\d.-]+L/
    );
    expect(container.querySelectorAll('[data-pane="volume"] rect')).toHaveLength(120);
    expect(container.querySelectorAll('[data-pane="awesome"] rect').length).toBeGreaterThan(0);
    expect(container.querySelector('[data-pane="rsi"] path[d^="M"]')).not.toBeNull();
    expect(screen.getByText('BTC/USD · Heikin Ashi')).toBeTruthy();
  });

  it('marks the chart so narrow screens can hide the OHLC readout but keep the title', () => {
    const { container } = render(<CandleChartBody {...idle} candles={waveCandles(200)} />);
    const readout = container.querySelectorAll(
      '.candle-chart [data-layer="legend"] text:first-child > tspan:not(:first-child)'
    );
    expect(readout.length).toBeGreaterThan(0);
    const title = container.querySelector(
      '.candle-chart [data-layer="legend"] text:first-child > tspan:first-child'
    );
    expect(title?.textContent).toBe('BTC/USD · Heikin Ashi');
    const css = readFileSync(path.join(__dirname, '../app/globals.css'), 'utf8');
    expect(css).toContain(
      ".candle-chart [data-layer='legend'] text:first-child > tspan:not(:first-child)"
    );
  });

  it('colours the mark-price tag and candles with the theme up and down tokens', () => {
    const { container } = render(<CandleChartBody {...idle} candles={waveCandles(200)} />);
    const tag = container.querySelector('[data-layer="last-price"] [data-tag="last-price"] rect');
    expect(['var(--color-success)', 'var(--color-destructive)']).toContain(
      tag?.getAttribute('fill')
    );
    const fills = new Set(
      [...container.querySelectorAll('[data-layer="candles"] rect')].map((rect) =>
        rect.getAttribute('fill')
      )
    );
    expect(fills).toEqual(new Set(['var(--color-success)', 'var(--color-destructive)']));
  });

  it('keeps the band legend and time axis inside a phone-width chart', () => {
    const { container } = render(
      <CandleChartBody {...idle} interval="1h" candles={waveCandles(200)} />
    );
    const bandValues = container.querySelector(
      '.candle-chart [data-layer="legend"] text:last-of-type > tspan:last-child'
    );
    expect(bandValues?.textContent).toMatch(/\$.*\$/);
    const timeLabels = [
      ...container.querySelectorAll('.candle-chart [data-layer="axes"] text[text-anchor="middle"]'),
    ].map((label) => label.textContent);
    expect(timeLabels.length).toBeGreaterThan(1);
    expect(new Set(timeLabels).size).toBe(timeLabels.length);
    const css = readFileSync(path.join(__dirname, '../app/globals.css'), 'utf8');
    expect(css).toContain('text:not(:first-child):not(:has(> tspan > tspan))');
    expect(css).toContain(
      ".candle-chart [data-layer='axes'] text:not([text-anchor]) + text[text-anchor='middle']"
    );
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
      expect(container.querySelector('[data-pane="awesome"]')).not.toBeNull();
    });
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });
});
