import type { Candle, PriceHistoryPoint } from '@stackr/models';
import { PriceHistoryPointSchema } from '@stackr/models';
import { z } from 'zod';

import { resolveBtcHistoryUrl } from './btc-history-config.js';
import { safeFetch } from './fetch-wrapper.js';
import { fetchOhlc } from './ohlc.js';
import { isBrowserWithOrigin } from './runtime.js';
import { parseOrThrow } from './validate.js';

/**
 * The full daily USD price history of BTC, for charts that need the whole
 * series rather than the 365 days the keyless CoinGecko tier allows.
 *
 * The source is blockchain.info's `market-price` chart, topped up with Kraken's
 * public daily closes for any days it has not published yet. The same-origin
 * `/api/btc-history` route and the non-browser fallback both build the series
 * with `buildBtcLongHistory` and `topUpBtcLongHistory`, so the two paths cannot
 * drift.
 */

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;

/** How much recent history keeps its daily resolution. */
export const BTC_HISTORY_DAILY_WINDOW_MS = 730 * DAY_MS;

/**
 * Ingress schema for the blockchain.info chart payload: `values` is a list of
 * `{ x: unixSeconds, y: usdPrice }` points. The other fields (`name`, `unit`,
 * `period`, `description`) are not consumed.
 */
const BlockchainInfoChartSchema = z.object({
  values: z.array(z.object({ x: z.number(), y: z.number() })),
});

type BlockchainInfoChart = z.infer<typeof BlockchainInfoChartSchema>;

const PriceHistorySchema = z.array(PriceHistoryPointSchema);

/**
 * Pure normalization from the blockchain.info chart to ascending
 * `PriceHistoryPoint[]` with millisecond timestamps. The chart reports a price
 * of 0 for every day before BTC first traded, so non-positive prices are
 * dropped: a zero is "no market yet", and it would break a log-scale axis.
 */
export function normalizeBlockchainInfoChart(data: BlockchainInfoChart): PriceHistoryPoint[] {
  const points = data.values
    .filter((value) => value.y > 0)
    .map((value) => ({ timestamp: value.x * 1000, price: value.y }))
    .sort((a, b) => a.timestamp - b.timestamp);

  return parseOrThrow(PriceHistorySchema, points, 'btcLongHistory.normalize(egress)');
}

/**
 * Thin an ascending series to one point per week for everything older than
 * `dailyWindowMs` before `now`, and keep every point inside that window.
 *
 * Weeks are fixed seven-day buckets counted from the Unix epoch, so a given
 * old point lands in the same bucket whenever the function runs. The last
 * point of each bucket is the one kept, which makes it that week's close.
 */
export function thinToWeekly(
  points: PriceHistoryPoint[],
  now: number,
  dailyWindowMs: number = BTC_HISTORY_DAILY_WINDOW_MS
): PriceHistoryPoint[] {
  const cutoff = now - dailyWindowMs;
  const thinned: PriceHistoryPoint[] = [];
  let lastWeek: number | undefined;

  for (const point of points) {
    if (point.timestamp >= cutoff) {
      thinned.push(point);
      continue;
    }

    const week = Math.floor(point.timestamp / WEEK_MS);
    if (week === lastWeek) {
      thinned[thinned.length - 1] = point;
    } else {
      thinned.push(point);
      lastWeek = week;
    }
  }

  return thinned;
}

/**
 * Validate a raw blockchain.info chart payload and turn it into the series the
 * app charts: positive prices only, weekly beyond the daily window, daily
 * inside it. Throws when the payload is malformed or holds no positive price.
 */
export function buildBtcLongHistory(payload: unknown, now: number): PriceHistoryPoint[] {
  const data = parseOrThrow(BlockchainInfoChartSchema, payload, 'btcLongHistory.build(ingress)');
  const points = thinToWeekly(normalizeBlockchainInfoChart(data), now);

  if (points.length === 0) {
    throw new Error('btcLongHistory.build: upstream returned no priced points');
  }

  return points;
}

/**
 * Append daily closes that are newer than the last point of `history`.
 *
 * blockchain.info's chart can stop updating for days at a time, so the series
 * is topped up from Kraken's public daily candles. A candle counts only once
 * its UTC day has ended, so the day still trading is never shown as a close.
 * Each close is stamped at the start of its UTC day, as blockchain.info's
 * points are.
 */
export function appendDailyCloses(
  history: PriceHistoryPoint[],
  candles: Candle[],
  now: number
): PriceHistoryPoint[] {
  const last = history.at(-1);
  const lastDay = last === undefined ? -Infinity : Math.floor(last.timestamp / DAY_MS);
  const today = Math.floor(now / DAY_MS);
  const closes = [...candles]
    .sort((a, b) => a.time - b.time)
    .filter((candle) => {
      const day = Math.floor(candle.time / DAY_MS);
      return day > lastDay && day < today && candle.close > 0;
    })
    .map((candle) => ({
      timestamp: Math.floor(candle.time / DAY_MS) * DAY_MS,
      price: candle.close,
    }));

  return [...history, ...closes];
}

/** The history with Kraken's latest daily closes added, and whether that read worked. */
export interface ToppedUpBtcHistory {
  points: PriceHistoryPoint[];
  toppedUp: boolean;
}

/** How long the optional Kraken read may take before the series is returned without it. */
export const BTC_HISTORY_TOP_UP_TIMEOUT_MS = 4_000;

/**
 * Top up a built history with Kraken's daily BTC/USD closes. The top-up is
 * best effort: if Kraken fails or does not answer within `timeoutMs`, the
 * request is cancelled, the blockchain.info series is returned as it is and
 * `toppedUp` is false, so the page still draws and says how old its last
 * close is.
 */
export async function topUpBtcLongHistory(
  history: PriceHistoryPoint[],
  now: number,
  timeoutMs: number = BTC_HISTORY_TOP_UP_TIMEOUT_MS
): Promise<ToppedUpBtcHistory> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error('btcLongHistory.topUp: Kraken read timed out'));
    }, timeoutMs);
  });

  try {
    const candles = await Promise.race([fetchOhlc('btc', '1d', controller.signal), deadline]);
    return { points: appendDailyCloses(history, candles, now), toppedUp: true };
  } catch {
    return { points: history, toppedUp: false };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Daily USD price of BTC from its first traded day to today, oldest first.
 * Weekly for everything older than two years, daily for the last two.
 *
 * Browser: reads the already validated and thinned series from the same-origin
 * route, and validates it again. Non-browser: reads the public upstreams and
 * builds the same series locally.
 */
export async function fetchBtcLongHistory(
  inBrowser: boolean = isBrowserWithOrigin()
): Promise<PriceHistoryPoint[]> {
  const res = await safeFetch(resolveBtcHistoryUrl(inBrowser));
  const payload: unknown = await res.json();

  if (inBrowser) {
    return parseOrThrow(PriceHistorySchema, payload, 'btcLongHistory.fetch(ingress)');
  }

  const now = Date.now();
  const { points } = await topUpBtcLongHistory(buildBtcLongHistory(payload, now), now);
  return points;
}
