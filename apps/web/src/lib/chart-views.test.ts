import { afterAll, describe, expect, it, vi } from 'vitest';

import type { ChartAsset } from './chart-assets';
import {
  availableChartViews,
  candleChartTitle,
  formatCandleAxisTime,
  formatCrosshairTime,
  hasEnoughCandleHistory,
  resolveChartView,
} from './chart-views';

// Pin a zone behind UTC before the formatters in chart-views are built, so a
// UTC-midnight candle falls on the previous local day. Any formatter that loses
// its UTC setting then shows the wrong date and these tests fail.
vi.hoisted(() => {
  vi.stubEnv('TZ', 'America/Los_Angeles');
});

afterAll(() => {
  vi.unstubAllEnvs();
});

const btc: ChartAsset = { kind: 'crypto', chain: 'btc', label: 'Bitcoin (BTC)' };
const eth: ChartAsset = { kind: 'crypto', chain: 'eth', label: 'Ethereum (ETH)' };
const vtx: ChartAsset = {
  kind: 'tokenized',
  symbol: 'VTx',
  label: 'Vanguard All-World (VTx)',
  wsPair: 'VTx/USD',
  midPrice: 147,
  liveFeed: true,
};
const stock: ChartAsset = { kind: 'stock', symbol: 'AAPL', label: 'AAPL' };

function ids(asset: ChartAsset | undefined): string[] {
  return availableChartViews(asset).map((option) => option.id);
}

describe('availableChartViews', () => {
  it('offers every view for bitcoin', () => {
    expect(ids(btc)).toEqual(['price', 'candles', 'stock-to-flow']);
  });

  it('offers price and candles for other crypto assets and Kraken tokenized ETFs', () => {
    expect(ids(eth)).toEqual(['price', 'candles']);
    expect(ids(vtx)).toEqual(['price', 'candles']);
  });

  it('offers only the price line for stocks and for no asset', () => {
    expect(ids(stock)).toEqual(['price']);
    expect(ids(undefined)).toEqual(['price']);
  });
});

describe('resolveChartView', () => {
  it('keeps a view the asset supports', () => {
    expect(resolveChartView('stock-to-flow', btc)).toBe('stock-to-flow');
    expect(resolveChartView('candles', eth)).toBe('candles');
  });

  it('falls back to the price line when the asset does not support the view', () => {
    expect(resolveChartView('stock-to-flow', eth)).toBe('price');
    expect(resolveChartView('candles', stock)).toBe('price');
  });
});

describe('formatCrosshairTime', () => {
  it('shows the date and the UTC time of the candle', () => {
    expect(formatCrosshairTime(Date.UTC(2026, 10, 11, 12, 0))).toBe('11 Nov 26, 12:00');
  });
});

describe('formatCandleAxisTime', () => {
  it('distinguishes daily ticks and agrees with their crosshair dates at UTC midnight', () => {
    expect(new Date(Date.UTC(2026, 11, 6)).getDate()).toBe(5);

    const first = Date.UTC(2026, 11, 6);
    const second = Date.UTC(2026, 11, 20);

    expect(formatCandleAxisTime(first, '1d')).toBe('Dec 6');
    expect(formatCrosshairTime(first)).toBe('6 Dec 26, 00:00');
    expect(formatCandleAxisTime(second, '1d')).toBe('Dec 20');
  });

  it('keeps intraday day labels and weekly month/year labels in UTC', () => {
    const firstOfDecember = Date.UTC(2026, 11, 1);
    expect(formatCandleAxisTime(firstOfDecember, '4h')).toBe('Dec 1 00:00');
    expect(formatCandleAxisTime(firstOfDecember, '1w')).toBe('Dec 26');
  });

  it('never repeats a label for two intraday ticks on the same day', () => {
    // 120 hourly candles split into six ticks puts a tick every 20 hours, so
    // two of them land on 15 Dec.
    const ticks = Array.from({ length: 6 }, (_, i) => Date.UTC(2026, 11, 15, 2 + i * 20));
    const labels = ticks.map((ms) => formatCandleAxisTime(ms, '1h'));
    expect(labels).toEqual([
      'Dec 15 02:00',
      'Dec 15 22:00',
      'Dec 16 18:00',
      'Dec 17 14:00',
      'Dec 18 10:00',
      'Dec 19 06:00',
    ]);
    expect(new Set(labels).size).toBe(labels.length);
    expect(formatCandleAxisTime(Date.UTC(2026, 11, 17, 9, 45), '15m')).toBe('Dec 17 09:45');
  });
});

describe('hasEnoughCandleHistory', () => {
  it('needs 40 candles for the indicators to warm up', () => {
    expect(hasEnoughCandleHistory(39)).toBe(false);
    expect(hasEnoughCandleHistory(40)).toBe(true);
  });
});

describe('candleChartTitle', () => {
  it('names the USD pair and the candle style', () => {
    expect(candleChartTitle('btc')).toBe('BTC/USD · Heikin Ashi');
    expect(candleChartTitle('stx')).toBe('STX/USD · Heikin Ashi');
  });
});
