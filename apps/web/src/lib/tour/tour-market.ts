/**
 * Turns public market data into the tour's integer figures.
 *
 * Every input arrives as `unknown` and is checked field by field, so a quote
 * of zero, a missing coin or a malformed book falls back to the sample rather
 * than reaching a total. Prices become integer micro-euros and sizes become
 * sats, so the model keeps its float-free arithmetic.
 */

import {
  MICRO_EUR_PER_EUR,
  SATS_PER_BTC,
  type TourBook,
  type TourCandle,
  type TourDepthLevel,
  type TourPriceHistory,
  type TourPrices,
} from './tour-model';

/** How many levels each side of the live book contributes to the depth chart. */
export const TOUR_BOOK_LEVELS = 10;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isPositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * The highest price per coin the tour accepts, in euros. Anything above is a
 * broken answer, and staying under it keeps every micro-euro price, and every
 * value in cents, a safe integer.
 */
export const MAX_PRICE_EUR = 1_000_000_000;

/** A positive euro price that converts to a safe integer of micro-euros. */
function isPrice(value: unknown): value is number {
  return (
    isPositive(value) &&
    value <= MAX_PRICE_EUR &&
    Number.isSafeInteger(Math.round(value * MICRO_EUR_PER_EUR))
  );
}

/** A positive BTC size that converts to a safe integer of sats. */
function isSize(value: unknown): value is number {
  return isPositive(value) && Number.isSafeInteger(Math.round(value * SATS_PER_BTC));
}

function toMicroEur(euros: number): number {
  return Math.round(euros * MICRO_EUR_PER_EUR);
}

interface Quote {
  fiatPrice: number;
  /** Null when the source sent no change: the price is live, the change unknown. */
  change24h: number | null;
}

function findQuote(quotes: readonly unknown[], chain: 'btc' | 'stx'): Quote | null {
  for (const quote of quotes) {
    if (!isRecord(quote) || quote.chain !== chain || quote.currency !== 'eur') continue;
    const { fiatPrice, change24h } = quote;
    // When the source has no euro figure it repeats the dollar one under a
    // euro label and marks it. A euro price equal to the dollar price with no
    // marker is a real quote.
    if (quote.fiatPriceMissing === true) continue;
    if (!isPrice(fiatPrice)) continue;
    // A change the source never sent arrives as 0 with a marker. It is shown
    // as no change at all, never as a live 0%. A real 0 has no marker.
    if (quote.change24hMissing === true) return { fiatPrice, change24h: null };
    if (isFiniteNumber(change24h)) return { fiatPrice, change24h };
  }
  return null;
}

/**
 * Live EUR prices for BTC and STX from a price lookup, or null when either
 * coin is missing, zero, absurdly large, not a number, or a dollar figure
 * standing in for a missing euro one. A missing 24h change keeps the price
 * live and leaves the change null. Both or neither: a total that mixes
 * one live price with one sample price would match no real moment.
 */
export function pricesFromQuotes(quotes: unknown): TourPrices | null {
  if (!Array.isArray(quotes)) return null;
  const btc = findQuote(quotes, 'btc');
  const stx = findQuote(quotes, 'stx');
  if (!btc || !stx) return null;
  return {
    btcMicroEur: toMicroEur(btc.fiatPrice),
    stxMicroEur: toMicroEur(stx.fiatPrice),
    btcChangePercent: btc.change24h,
    stxChangePercent: stx.change24h,
    source: 'live',
  };
}

interface PricePoint {
  timestamp: number;
  price: number;
}

function pricePoints(value: unknown): PricePoint[] | null {
  if (!Array.isArray(value) || value.length < 2) return null;
  const points: PricePoint[] = [];
  for (const point of value) {
    if (!isRecord(point)) return null;
    const { timestamp, price } = point;
    if (!isFiniteNumber(timestamp) || !isPrice(price)) return null;
    points.push({ timestamp, price });
  }
  return points.sort((a, b) => a.timestamp - b.timestamp);
}

/** The last price at or before `time`, or the first price when none is. */
function priceAt(points: readonly PricePoint[], time: number): number {
  let found = points[0]?.price ?? 0;
  for (const point of points) {
    if (point.timestamp > time) break;
    found = point.price;
  }
  return found;
}

/**
 * BTC and STX price histories resampled onto `samples` shared times, so each
 * step of the portfolio chart prices both coins at the same moment. Null when
 * either history is missing, malformed or the two do not overlap.
 */
export function historyFromPoints(
  btc: unknown,
  stx: unknown,
  samples: number
): TourPriceHistory | null {
  const btcPoints = pricePoints(btc);
  const stxPoints = pricePoints(stx);
  if (!btcPoints || !stxPoints || samples < 2) return null;
  const start = Math.max(btcPoints[0]?.timestamp ?? 0, stxPoints[0]?.timestamp ?? 0);
  const end = Math.min(
    btcPoints[btcPoints.length - 1]?.timestamp ?? 0,
    stxPoints[stxPoints.length - 1]?.timestamp ?? 0
  );
  if (end <= start) return null;
  const times = Array.from(
    { length: samples },
    (_, index) => start + ((end - start) * index) / (samples - 1)
  );
  return {
    btcMicroEur: times.map((time) => toMicroEur(priceAt(btcPoints, time))),
    stxMicroEur: times.map((time) => toMicroEur(priceAt(stxPoints, time))),
  };
}

/**
 * Candles in euros, one per `bucketMs`, from a price history. Each candle
 * opens at the first price in its window, closes at the last, and its wick
 * spans the highest and lowest sampled price. Null when the history is
 * missing or malformed.
 */
export function candlesFromPoints(points: unknown, bucketMs: number): TourCandle[] | null {
  const valid = pricePoints(points);
  if (!valid || bucketMs <= 0) return null;
  const candles: TourCandle[] = [];
  let bucket: number | null = null;
  for (const { timestamp, price } of valid) {
    const key = Math.floor(timestamp / bucketMs);
    const current = candles[candles.length - 1];
    if (key !== bucket || !current) {
      bucket = key;
      candles.push({ open: price, high: price, low: price, close: price });
      continue;
    }
    current.high = Math.max(current.high, price);
    current.low = Math.min(current.low, price);
    current.close = price;
  }
  return candles.length >= 2 ? candles : null;
}

function depthLevels(side: unknown): TourDepthLevel[] | null {
  if (!Array.isArray(side) || side.length === 0) return null;
  const levels: TourDepthLevel[] = [];
  for (const order of side.slice(0, TOUR_BOOK_LEVELS)) {
    if (!isRecord(order)) return null;
    const { price, cumulativeAmount } = order;
    if (!isPrice(price) || !isSize(cumulativeAmount)) return null;
    levels.push({
      priceCents: Math.round(price * 100),
      cumulativeSats: Math.round(cumulativeAmount * SATS_PER_BTC),
    });
  }
  return levels;
}

/**
 * The top of a live BTC/EUR book, best level first on each side. Null when a
 * side is empty or malformed, or when the book is crossed (bid at or above
 * ask), which a healthy book never is.
 */
export function bookFromOrderBook(book: unknown): TourBook | null {
  if (!isRecord(book)) return null;
  const bids = depthLevels(book.bids);
  const asks = depthLevels(book.asks);
  const bestBid = bids?.[0];
  const bestAsk = asks?.[0];
  if (!bids || !asks || !bestBid || !bestAsk) return null;
  if (bestBid.priceCents >= bestAsk.priceCents) return null;
  return {
    bestBidCents: bestBid.priceCents,
    bestAskCents: bestAsk.priceCents,
    bids,
    asks,
    source: 'live',
  };
}
