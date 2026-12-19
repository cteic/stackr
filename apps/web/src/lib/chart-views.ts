import { chainMeta, type CandleInterval, type Chain } from '@stackr/models';

import type { ChartAsset } from './chart-assets';

export type ChartView = 'price' | 'candles' | 'stock-to-flow';

export interface ChartViewOption {
  id: ChartView;
  label: string;
}

const PRICE: ChartViewOption = { id: 'price', label: 'Price' };
const CANDLES: ChartViewOption = { id: 'candles', label: 'Heikin Ashi' };
const STOCK_TO_FLOW: ChartViewOption = { id: 'stock-to-flow', label: 'Stock-to-Flow' };

/**
 * The chart views an asset supports. Candles come from Kraken, which only
 * quotes the crypto pairs, and Stock-to-Flow is a Bitcoin issuance model, so
 * stocks get the price line alone and only BTC gets all three.
 */
export function availableChartViews(asset: ChartAsset | undefined): ChartViewOption[] {
  if (!asset) return [PRICE];
  if (asset.kind === 'tokenized') return [PRICE, CANDLES];
  if (asset.kind !== 'crypto') return [PRICE];
  return asset.chain === 'btc' ? [PRICE, CANDLES, STOCK_TO_FLOW] : [PRICE, CANDLES];
}

/** The requested view when the asset supports it, otherwise the price line. */
export function resolveChartView(view: ChartView, asset: ChartAsset | undefined): ChartView {
  return availableChartViews(asset).some((option) => option.id === view) ? view : 'price';
}

export interface CandleIntervalOption {
  value: CandleInterval;
  label: string;
}

export const CANDLE_INTERVALS: CandleIntervalOption[] = [
  { value: '15m', label: '15m' },
  { value: '1h', label: '1H' },
  { value: '4h', label: '4H' },
  { value: '1d', label: '1D' },
  { value: '1w', label: '1W' },
];

// Fewer candles than this and neither indicator has finished warming up.
export const MIN_CANDLE_HISTORY = 40;

export function hasEnoughCandleHistory(count: number): boolean {
  return count >= MIN_CANDLE_HISTORY;
}

/** How many candles the chart draws. The rest are history for the indicators. */
export const VISIBLE_CANDLES = 120;

const crosshairTime = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'UTC',
});

export function formatCrosshairTime(ms: number): string {
  return crosshairTime.format(ms);
}

const candleDay = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
const candleMonth = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  year: '2-digit',
  timeZone: 'UTC',
});

const INTRADAY_INTERVALS: ReadonlySet<CandleInterval> = new Set(['15m', '1h', '4h']);

/**
 * Intraday ticks can fall twice on one day, so they carry the UTC hour too:
 * "Dec 17 06:00" and "Dec 17 20:00" instead of two "Dec 17" labels.
 */
function formatIntradayAxisTime(ms: number): string {
  const date = new Date(ms);
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  return `${candleDay.format(ms)} ${hh}:${mm}`;
}

/** Keep axis labels on the same UTC calendar as the candle crosshair. */
export function formatCandleAxisTime(ms: number, interval: CandleInterval): string {
  if (INTRADAY_INTERVALS.has(interval)) return formatIntradayAxisTime(ms);
  return (interval === '1w' ? candleMonth : candleDay).format(ms);
}

export function candleChartTitle(chain: Chain): string {
  return `${chainMeta[chain].symbol}/USD · Heikin Ashi`;
}

export function tokenizedCandleChartTitle(symbol: string): string {
  return `${symbol}/USD · Heikin Ashi`;
}
