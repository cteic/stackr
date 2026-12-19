import { describe, expect, it } from 'vitest';

import type { ChartAsset } from './chart-assets';
import {
  availableChartViews,
  candleAxisDays,
  candleChartTitle,
  formatCrosshairTime,
  hasEnoughCandleHistory,
  resolveChartView,
} from './chart-views';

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

describe('candleAxisDays', () => {
  it('labels intraday and daily candles by day and weekly candles by month', () => {
    expect(candleAxisDays('15m')).toBe(30);
    expect(candleAxisDays('1h')).toBe(30);
    expect(candleAxisDays('4h')).toBe(30);
    expect(candleAxisDays('1d')).toBe(30);
    expect(candleAxisDays('1w')).toBe(365);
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
