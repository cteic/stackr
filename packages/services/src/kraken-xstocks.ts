import type {
  Candle,
  CandleInterval,
  PriceHistoryPoint,
  StockQuote,
  StockSearchResult,
} from '@stackr/models';
import { PriceHistoryPointSchema, StockQuoteSchema, StockSearchResultSchema } from '@stackr/models';
import { z } from 'zod';

import { safeFetch } from './fetch-wrapper.js';
import { parseKrakenOhlc } from './ohlc.js';
import { ServiceException } from './service-error.js';
import { parseOrThrow } from './validate.js';

const KRAKEN_TICKER_URL = 'https://api.kraken.com/0/public/Ticker';
const KRAKEN_OHLC_URL = 'https://api.kraken.com/0/public/OHLC';
const TOKENIZED_ASSET_CLASS = 'tokenized_asset';

export type KrakenTokenizedCategory = 'etf' | 'equity' | 'commodity';

export interface KrakenTokenizedAsset {
  /** Kraken base ticker (e.g. `VTx`, `VOOx`, `AAPLx`). */
  symbol: string;
  /** Human-readable fund or company name. */
  name: string;
  /** Concise label for chart dropdowns and quick-pick chips. */
  shortLabel: string;
  category: KrakenTokenizedCategory;
  /** Kraken REST `pair` parameter (e.g. `VTxUSD`). */
  restPair: string;
  /** Kraken WebSocket v2 `symbol` parameter (e.g. `VTx/USD`). */
  wsPair: string;
  /** Plausible USD mid price for mock orderbook / offline demo fallback. */
  fallbackMidPrice: number;
  /** Whether to include by default in the `/market` asset picker. */
  featuredInMarkets: boolean;
  /** Extra search terms (including UCITS equivalents like `vwce` / `vwrl`). */
  aliases: readonly string[];
}

/**
 * Curated Kraken xStocks (verified online on `/0/public/AssetPairs?aclass_base=tokenized_asset`).
 *
 * All pairs trade keyless via Kraken's public REST (`asset_class=tokenized_asset`)
 * and WebSocket v2 (`wss://ws.kraken.com/v2`) endpoints with CORS enabled.
 */
export const KRAKEN_TOKENIZED_ASSETS: readonly KrakenTokenizedAsset[] = [
  {
    symbol: 'VTx',
    name: 'Vanguard Total World Stock ETF (All-World)',
    shortLabel: 'Vanguard All-World (VTx)',
    category: 'etf',
    restPair: 'VTxUSD',
    wsPair: 'VTx/USD',
    fallbackMidPrice: 147,
    featuredInMarkets: true,
    aliases: [
      'vanguard',
      'all world',
      'all-world',
      'world',
      'global',
      'ftse',
      'vt',
      'vwce',
      'vwrl',
      'etf',
    ],
  },
  {
    symbol: 'VOOx',
    name: 'Vanguard S&P 500 ETF',
    shortLabel: 'Vanguard S&P 500 (VOOx)',
    category: 'etf',
    restPair: 'VOOxUSD',
    wsPair: 'VOOx/USD',
    fallbackMidPrice: 645,
    featuredInMarkets: true,
    aliases: ['vanguard', 's&p', 'sp500', 's&p 500', 'voo', 'vusa', 'vuag', 'etf'],
  },
  {
    symbol: 'VTIx',
    name: 'Vanguard Total Stock Market ETF',
    shortLabel: 'Vanguard Total US (VTIx)',
    category: 'etf',
    restPair: 'VTIxUSD',
    wsPair: 'VTIx/USD',
    fallbackMidPrice: 350,
    featuredInMarkets: false,
    aliases: ['vanguard', 'total market', 'us market', 'vti', 'etf'],
  },
  {
    symbol: 'VXUSx',
    name: 'Vanguard Total International Stock ETF',
    shortLabel: 'Vanguard Ex-US (VXUSx)',
    category: 'etf',
    restPair: 'VXUSxUSD',
    wsPair: 'VXUSx/USD',
    fallbackMidPrice: 70,
    featuredInMarkets: false,
    aliases: ['vanguard', 'international', 'ex-us', 'vxus', 'etf'],
  },
  {
    symbol: 'VGKx',
    name: 'Vanguard FTSE Europe ETF',
    shortLabel: 'Vanguard Europe (VGKx)',
    category: 'etf',
    restPair: 'VGKxUSD',
    wsPair: 'VGKx/USD',
    fallbackMidPrice: 76,
    featuredInMarkets: false,
    aliases: ['vanguard', 'europe', 'ftse europe', 'vgk', 'etf'],
  },
  {
    symbol: 'SPYx',
    name: 'SPDR S&P 500 ETF Trust',
    shortLabel: 'SPDR S&P 500 (SPYx)',
    category: 'etf',
    restPair: 'SPYxUSD',
    wsPair: 'SPYx/USD',
    fallbackMidPrice: 700,
    featuredInMarkets: false,
    aliases: ['spdr', 's&p', 'sp500', 'spy', 'etf'],
  },
  {
    symbol: 'QQQx',
    name: 'Invesco QQQ Trust (Nasdaq-100)',
    shortLabel: 'Nasdaq-100 (QQQx)',
    category: 'etf',
    restPair: 'QQQxUSD',
    wsPair: 'QQQx/USD',
    fallbackMidPrice: 635,
    featuredInMarkets: true,
    aliases: ['nasdaq', 'nasdaq 100', 'invesco', 'qqq', 'eqqq', 'tech', 'etf'],
  },
  {
    symbol: 'GLDx',
    name: 'SPDR Gold Shares',
    shortLabel: 'Gold ETF (GLDx)',
    category: 'commodity',
    restPair: 'GLDxUSD',
    wsPair: 'GLDx/USD',
    fallbackMidPrice: 338,
    featuredInMarkets: true,
    aliases: ['gold', 'spdr gold', 'gld', 'commodity', 'etf'],
  },
  {
    symbol: 'SLVx',
    name: 'iShares Silver Trust',
    shortLabel: 'Silver ETF (SLVx)',
    category: 'commodity',
    restPair: 'SLVxUSD',
    wsPair: 'SLVx/USD',
    fallbackMidPrice: 32,
    featuredInMarkets: false,
    aliases: ['silver', 'ishares', 'slv', 'commodity', 'etf'],
  },
  {
    symbol: 'AAPLx',
    name: 'Apple (xStock)',
    shortLabel: 'Apple (AAPLx)',
    category: 'equity',
    restPair: 'AAPLxUSD',
    wsPair: 'AAPLx/USD',
    fallbackMidPrice: 235,
    featuredInMarkets: false,
    aliases: ['apple', 'aapl', 'stock'],
  },
  {
    symbol: 'NVDAx',
    name: 'Nvidia (xStock)',
    shortLabel: 'Nvidia (NVDAx)',
    category: 'equity',
    restPair: 'NVDAxUSD',
    wsPair: 'NVDAx/USD',
    fallbackMidPrice: 145,
    featuredInMarkets: false,
    aliases: ['nvidia', 'nvda', 'ai', 'stock'],
  },
  {
    symbol: 'MSFTx',
    name: 'Microsoft (xStock)',
    shortLabel: 'Microsoft (MSFTx)',
    category: 'equity',
    restPair: 'MSFTxUSD',
    wsPair: 'MSFTx/USD',
    fallbackMidPrice: 440,
    featuredInMarkets: false,
    aliases: ['microsoft', 'msft', 'stock'],
  },
  {
    symbol: 'TSLAx',
    name: 'Tesla (xStock)',
    shortLabel: 'Tesla (TSLAx)',
    category: 'equity',
    restPair: 'TSLAxUSD',
    wsPair: 'TSLAx/USD',
    fallbackMidPrice: 350,
    featuredInMarkets: false,
    aliases: ['tesla', 'tsla', 'stock'],
  },
];

const CURATED_BY_LOWER = new Map(
  KRAKEN_TOKENIZED_ASSETS.map((asset) => [asset.symbol.toLowerCase(), asset])
);

const XSTOCK_SYMBOL_REGEX = /^[A-Z]{1,6}x$/;

export function getKrakenTokenizedAsset(symbol: string): KrakenTokenizedAsset | undefined {
  const trimmed = symbol.trim();
  // SPYX is an ordinary listed fund, not a spelling of the SPYx token.
  return trimmed.endsWith('X') ? undefined : CURATED_BY_LOWER.get(trimmed.toLowerCase());
}

/**
 * Recognizes curated Kraken xStocks (case-insensitive) as well as any custom
 * Kraken xStock ticker matching the `<TICKER>x` convention (e.g. `MSTRx`, `AMZNx`).
 */
export function isKrakenTokenizedSymbol(symbol: string): boolean {
  const trimmed = symbol.trim();
  return getKrakenTokenizedAsset(trimmed) !== undefined || XSTOCK_SYMBOL_REGEX.test(trimmed);
}

export function resolveKrakenTokenizedAsset(symbol: string): KrakenTokenizedAsset | undefined {
  const curated = getKrakenTokenizedAsset(symbol);
  if (curated) return curated;
  const trimmed = symbol.trim();
  if (!XSTOCK_SYMBOL_REGEX.test(trimmed)) return undefined;
  return {
    symbol: trimmed,
    name: `${trimmed} (Kraken xStock)`,
    shortLabel: trimmed,
    category: 'equity',
    restPair: `${trimmed}USD`,
    wsPair: `${trimmed}/USD`,
    fallbackMidPrice: 100,
    featuredInMarkets: false,
    aliases: [],
  };
}

const CATEGORY_LABEL: Record<KrakenTokenizedCategory, string> = {
  etf: 'Tokenized ETF',
  equity: 'Tokenized Stock',
  commodity: 'Tokenized Commodity',
};

export function searchKrakenTokenizedAssets(query: string): StockSearchResult[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];

  const tokens = needle.split(/\s+/).filter(Boolean);
  const matches = KRAKEN_TOKENIZED_ASSETS.filter((asset) => {
    const haystack = [asset.symbol, asset.name, asset.shortLabel, ...asset.aliases]
      .join(' ')
      .toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });

  const normalized = matches.map((asset) => ({
    symbol: asset.symbol,
    name: asset.name,
    type: CATEGORY_LABEL[asset.category],
    region: 'Kraken xStock',
    currency: 'USD',
  }));

  return parseOrThrow(z.array(StockSearchResultSchema), normalized, 'krakenXStocks.search(egress)');
}

const KrakenTickerEntrySchema = z.object({
  a: z.tuple([z.string(), z.string(), z.string()]).optional(),
  b: z.tuple([z.string(), z.string(), z.string()]).optional(),
  c: z.tuple([z.string(), z.string()]).optional(),
  o: z.string().optional(),
});

const KrakenTickerResponseSchema = z.object({
  error: z.array(z.string()),
  result: z.record(z.string(), KrakenTickerEntrySchema).optional(),
});

/**
 * Parse Kraken's `Ticker` payload for `tokenized_asset` pairs into domain `StockQuote[]`.
 *
 * Low-turnover ETFs (such as `VTxUSD` outside US hours) can report `o: "0.00"`
 * when no trade has printed since UTC midnight; we guard `open > 0` so daily
 * change stays `0` rather than `Infinity` or `+100%`.
 */
export function parseKrakenTokenizedTickers(
  payload: unknown,
  symbols: readonly string[]
): StockQuote[] {
  const data = parseOrThrow(
    KrakenTickerResponseSchema,
    payload,
    'krakenXStocks.fetchQuotes(ingress)'
  );
  const result = data.result ?? {};
  const [firstError] = data.error;
  // Kraken reports one unknown pair as an error beside the quotes it did find.
  if (firstError !== undefined && Object.keys(result).length === 0) {
    if (/rate limit|too many requests/i.test(firstError)) {
      throw new ServiceException({ kind: 'rate-limited', message: firstError });
    }
    throw new ServiceException({ kind: 'upstream', status: 200, message: firstError });
  }

  const quotes: StockQuote[] = [];

  for (const symbol of symbols) {
    const resolved = resolveKrakenTokenizedAsset(symbol);
    if (!resolved) continue;
    const entry = result[resolved.restPair];
    if (!entry) continue;

    const last = Number.parseFloat(entry.c?.[0] ?? '');
    const bid = Number.parseFloat(entry.b?.[0] ?? '');
    const ask = Number.parseFloat(entry.a?.[0] ?? '');
    const mid =
      Number.isFinite(bid) && Number.isFinite(ask) && bid > 0 && ask > 0
        ? (bid + ask) / 2
        : Number.NaN;
    const price = Number.isFinite(last) && last > 0 ? last : mid;
    if (!Number.isFinite(price) || price <= 0) continue;

    const open = Number.parseFloat(entry.o ?? '');
    const hasOpen = Number.isFinite(open) && open > 0;
    const change = hasOpen ? Number((price - open).toFixed(4)) : 0;
    const changePercent = hasOpen ? Number((((price - open) / open) * 100).toFixed(2)) : 0;

    quotes.push({
      symbol: resolved.symbol,
      price,
      change,
      changePercent,
    });
  }

  return parseOrThrow(z.array(StockQuoteSchema), quotes, 'krakenXStocks.fetchQuotes(egress)');
}

/** Batch spot quotes for one or more Kraken tokenized equities/ETFs in a single keyless call. */
export async function fetchKrakenTokenizedQuotes(
  symbols: readonly string[]
): Promise<StockQuote[]> {
  const resolved = symbols
    .map((s) => resolveKrakenTokenizedAsset(s))
    .filter((a): a is KrakenTokenizedAsset => a !== undefined);
  if (resolved.length === 0) return [];

  const pairs = [...new Set(resolved.map((a) => a.restPair))].join(',');
  const url = `${KRAKEN_TICKER_URL}?pair=${encodeURIComponent(pairs)}&asset_class=${TOKENIZED_ASSET_CLASS}`;
  const res = await safeFetch(url);
  return parseKrakenTokenizedTickers(
    await res.json(),
    resolved.map((a) => a.symbol)
  );
}

const KRAKEN_INTERVAL_MINUTES: Record<CandleInterval, number> = {
  '15m': 15,
  '1h': 60,
  '4h': 240,
  '1d': 1440,
  '1w': 10080,
};

/** USD-quoted OHLC candles for a Kraken tokenized equity/ETF, oldest first. */
export async function fetchKrakenTokenizedOhlc(
  symbol: string,
  interval: CandleInterval
): Promise<Candle[]> {
  const resolved = resolveKrakenTokenizedAsset(symbol);
  if (!resolved) {
    throw new Error(`Unsupported Kraken tokenized symbol: ${symbol}`);
  }
  const url = `${KRAKEN_OHLC_URL}?pair=${encodeURIComponent(resolved.restPair)}&interval=${KRAKEN_INTERVAL_MINUTES[interval]}&asset_class=${TOKENIZED_ASSET_CLASS}`;
  const res = await safeFetch(url);
  return parseKrakenOhlc(await res.json());
}

function intervalForHistoryDays(days: number): CandleInterval {
  if (days <= 1) return '15m';
  if (days <= 7) return '1h';
  if (days <= 30) return '4h';
  return '1d';
}

/**
 * Close-price history for a Kraken tokenized equity/ETF, derived from Kraken's
 * public OHLC feed so 24H, 7D, 30D and 1Y charts all work keyless.
 */
export async function fetchKrakenTokenizedPriceHistory(
  symbol: string,
  days: number
): Promise<PriceHistoryPoint[]> {
  const interval = intervalForHistoryDays(days);
  const candles = await fetchKrakenTokenizedOhlc(symbol, interval);
  const cutoff = Date.now() - Math.max(days, 1) * 86_400_000;
  const windowed = candles.filter((c) => c.time >= cutoff);
  const source = windowed.length >= 2 ? windowed : candles;

  const points = source.map((candle) => ({
    timestamp: candle.time,
    price: candle.close,
  }));

  return parseOrThrow(
    z.array(PriceHistoryPointSchema),
    points,
    'krakenXStocks.fetchPriceHistory(egress)'
  );
}
