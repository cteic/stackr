import type { DataPoint } from '@stackr/charts';
import { chainMeta } from '@stackr/models';
import type { Chain, Currency, PriceHistoryPoint } from '@stackr/models';
import {
  getKrakenTokenizedAsset,
  KRAKEN_TOKENIZED_ASSETS,
  resolveKrakenTokenizedAsset,
  type Tick,
} from '@stackr/services';

export type ChartAsset =
  | { kind: 'crypto'; chain: Chain; label: string }
  | {
      kind: 'tokenized';
      symbol: string;
      label: string;
      wsPair: string;
      /** Null for a symbol with no live feed: it has no known price to centre a book on. */
      midPrice: number | null;
      /** False for a symbol outside the curated Kraken list: it has no known feed or price. */
      liveFeed: boolean;
    }
  | { kind: 'stock'; symbol: string; label: string };

export interface ChartRange {
  label: string;
  days: number;
}

export const CHART_RANGES: ChartRange[] = [
  { label: '24H', days: 1 },
  { label: '7D', days: 7 },
  { label: '30D', days: 30 },
  { label: '1Y', days: 365 },
];

// When the user tracks nothing yet, the page still demos with the core chains.
const DEFAULT_CHAINS: Chain[] = ['btc', 'eth', 'sol', 'stx', 'sui'];

/**
 * The assets a user can chart: the distinct chains they watch/connect (or the
 * default five), optional featured Kraken tokenized ETFs/funds, followed by
 * any tokenized or traditional stock symbols they hold.
 */
export function buildAssetOptions(input: {
  walletChains: Chain[];
  connectedChains: Chain[];
  stockSymbols: string[];
  includeFeaturedFunds?: boolean;
}): ChartAsset[] {
  const chainSet = new Set<Chain>([...input.walletChains, ...input.connectedChains]);
  const chains = chainSet.size > 0 ? [...chainSet] : DEFAULT_CHAINS;

  const crypto: ChartAsset[] = chains.map((chain) => ({
    kind: 'crypto',
    chain,
    label: `${chainMeta[chain].name} (${chainMeta[chain].symbol})`,
  }));

  const seenTokenized = new Set<string>();
  const tokenized: ChartAsset[] = [];
  const addTokenized = (symbol: string) => {
    const resolved = resolveKrakenTokenizedAsset(symbol);
    if (!resolved) return false;
    const key = resolved.symbol.toLowerCase();
    if (!seenTokenized.has(key)) {
      seenTokenized.add(key);
      const curated = getKrakenTokenizedAsset(symbol) !== undefined;
      tokenized.push({
        kind: 'tokenized',
        symbol: resolved.symbol,
        label: resolved.shortLabel,
        wsPair: resolved.wsPair,
        midPrice: curated ? resolved.fallbackMidPrice : null,
        liveFeed: curated,
      });
    }
    return true;
  };

  if (input.includeFeaturedFunds) {
    for (const asset of KRAKEN_TOKENIZED_ASSETS) {
      if (asset.featuredInMarkets) addTokenized(asset.symbol);
    }
  }

  const seenStocks = new Set<string>();
  const stocks: ChartAsset[] = [];
  for (const symbol of input.stockSymbols) {
    if (symbol.length === 0) continue;
    if (addTokenized(symbol)) continue;
    if (!seenStocks.has(symbol)) {
      seenStocks.add(symbol);
      stocks.push({ kind: 'stock', symbol, label: symbol });
    }
  }

  return [...crypto, ...tokenized, ...stocks];
}

export function assetId(asset: ChartAsset): string {
  if (asset.kind === 'crypto') return `crypto:${asset.chain}`;
  if (asset.kind === 'tokenized') return `tokenized:${asset.symbol}`;
  return `stock:${asset.symbol}`;
}

export function findAsset(options: ChartAsset[], id: string): ChartAsset | undefined {
  return options.find((option) => assetId(option) === id);
}

/** Alpha Vantage's free tier is daily-only, so intraday (24H) isn't available for stocks. */
export function isRangeAllowed(asset: ChartAsset, range: ChartRange): boolean {
  if (asset.kind === 'stock' && range.days < 7) return false;
  return true;
}

export function toDataPoints(history: PriceHistoryPoint[]): DataPoint[] {
  return history.map((point) => ({ x: point.timestamp, y: point.price }));
}

/**
 * Plausible mid prices for the mock order book, per chain. Live mode replaces
 * these with the real Kraken book, so they only need to be in the right
 * ballpark for the mock ladder to look sensible.
 */
const CRYPTO_MID_PRICE: Record<Chain, number> = {
  btc: 50_000,
  eth: 3_000,
  sol: 150,
  stx: 2,
  sui: 3,
};

/**
 * The Kraken trading pair (and mock mid price) for a crypto chain. The pair
 * string is derived from the chain's ticker symbol so it stays in step with
 * `chainMeta`.
 */
export function cryptoPair(chain: Chain): { pair: string; midPrice: number } {
  return { pair: `${chainMeta[chain].symbol}/USD`, midPrice: CRYPTO_MID_PRICE[chain] };
}

/**
 * Append the live tick tail to a polled history series so the chart's last
 * point tracks real time. Only ticks newer than the final polled point are
 * kept — the live feed extends the line, it never back-fills history. With no
 * ticks (Mock mode, stock asset, or socket down) the history is returned
 * unchanged.
 */
export function appendLiveTicks(history: DataPoint[], ticks: Tick[]): DataPoint[] {
  if (ticks.length === 0) {
    return history;
  }
  const lastX = history[history.length - 1]?.x ?? Number.NEGATIVE_INFINITY;
  const tail = ticks
    .filter((tick) => tick.timestamp > lastX)
    .map((tick) => ({ x: tick.timestamp, y: tick.price }));
  return tail.length > 0 ? [...history, ...tail] : history;
}

/**
 * Whether the live tick tail may be appended to a history series quoted in
 * `currency`. Kraken ticks are always in USD (see `cryptoPair`), so appending
 * them to a EUR or GBP series would draw a false jump at the end of the line
 * and report a USD price under another currency's symbol.
 */
export function canAppendLiveTicks(currency: Currency): boolean {
  return currency === 'usd';
}

// toLocaleTimeString and toLocaleDateString with options build a new
// formatter on every call. The axis formats a label per tick per render.
const hourMinute = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit' });
const monthDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const monthYear = new Intl.DateTimeFormat('en-US', { month: 'short', year: '2-digit' });

/** Axis/tooltip time label, granularity chosen to suit the selected range. */
export function formatAxisTime(ms: number, days: number): string {
  if (days <= 1) {
    return hourMinute.format(ms);
  }
  if (days <= 30) {
    return monthDay.format(ms);
  }
  return monthYear.format(ms);
}

export function getMarketChartColumnSpan(isCrypto: boolean): string {
  return isCrypto ? 'lg:col-span-2' : 'lg:col-span-3';
}

export function getMarketChangeClass(changePct: number): string {
  return changePct >= 0 ? 'text-success' : 'text-destructive';
}
