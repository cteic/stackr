import type { Candle, CandleInterval, Chain } from '@stackr/models';
import { CandleSchema } from '@stackr/models';
import { z } from 'zod';

import { safeFetch } from './fetch-wrapper.js';
import type { CandleAdapter } from './ports.js';
import { ServiceException } from './service-error.js';
import { parseOrThrow } from './validate.js';

/**
 * USD-quoted OHLC candles from Kraken's public REST API.
 *
 * Kraken is keyless for market data and answers with the caller's origin in
 * `access-control-allow-origin`, so the browser calls it directly and no
 * same-origin proxy sits in front of it. Each request returns at most the 720
 * most recent closed candles plus the candle still forming, which is the last
 * row. At one week per candle that reaches back to each pair's listing; at one
 * day it is about two years.
 */
const KRAKEN_OHLC_URL = 'https://api.kraken.com/0/public/OHLC';

/**
 * The Kraken USD pair for each chain's native asset, by the pair's `altname`.
 * Kraken answers under its own canonical key (`XXBTZUSD` for `XBTUSD`), so the
 * request name is never used to read the response.
 */
const KRAKEN_USD_PAIR: Record<Chain, string> = {
  btc: 'XBTUSD',
  eth: 'ETHUSD',
  sol: 'SOLUSD',
  stx: 'STXUSD',
  sui: 'SUIUSD',
};

/** Kraken's `interval` query value, in minutes, for each charted interval. */
const KRAKEN_INTERVAL_MINUTES: Record<CandleInterval, number> = {
  '15m': 15,
  '1h': 60,
  '4h': 240,
  '1d': 1440,
  '1w': 10080,
};

/**
 * Ingress schema for the Kraken envelope. Kraken reports failure inside a 200
 * body: `error` is non-empty and `result` is missing. On success `result`
 * holds the candle rows under the canonical pair key, beside a numeric `last`
 * cursor, so its values are left `unknown` here and narrowed below.
 */
const KrakenOhlcResponseSchema = z.object({
  error: z.array(z.string()),
  result: z.record(z.string(), z.unknown()).optional(),
});

/**
 * One Kraken candle row: `[time, open, high, low, close, vwap, volume, count]`.
 * `time` is the bucket start in Unix seconds. Prices and volume arrive as
 * decimal strings.
 */
/** A plain decimal such as `"97000.1"`. `parseFloat` would read `"1,234.5"` as 1. */
const KrakenDecimalSchema = z.string().regex(/^-?\d+(\.\d+)?$/);

const KrakenOhlcRowSchema = z.tuple([
  z.number(),
  KrakenDecimalSchema,
  KrakenDecimalSchema,
  KrakenDecimalSchema,
  KrakenDecimalSchema,
  KrakenDecimalSchema,
  KrakenDecimalSchema,
  z.number(),
]);

const KrakenOhlcRowsSchema = z.array(KrakenOhlcRowSchema);

export type KrakenOhlcRow = z.infer<typeof KrakenOhlcRowSchema>;

/**
 * Pure normalization from Kraken rows to `Candle[]`: seconds become
 * milliseconds and decimal strings become numbers. A string that is not a
 * number fails the egress parse, so a bad row rejects the read instead of
 * drawing a broken candle.
 */
export function normalizeKrakenOhlc(rows: KrakenOhlcRow[]): Candle[] {
  const checked = parseOrThrow(KrakenOhlcRowsSchema, rows, 'ohlc.fetchOhlc(ingress rows)');
  const candles = checked.map(([time, open, high, low, close, , volume]) => ({
    time: time * 1000,
    open: Number.parseFloat(open),
    high: Number.parseFloat(high),
    low: Number.parseFloat(low),
    close: Number.parseFloat(close),
    volume: Number.parseFloat(volume),
  }));

  return parseOrThrow(z.array(CandleSchema), candles, 'ohlc.fetchOhlc(egress)');
}

/**
 * Parse a Kraken OHLC response body into `Candle[]`.
 *
 * A non-empty `error` array rejects with a `ServiceException`: a throttle
 * message maps to `rate-limited` so the caller does not retry into it, and
 * anything else maps to `upstream`.
 */
export function parseKrakenOhlc(payload: unknown): Candle[] {
  const data = parseOrThrow(KrakenOhlcResponseSchema, payload, 'ohlc.fetchOhlc(ingress)');
  const [firstError] = data.error;

  if (firstError !== undefined) {
    if (/rate limit|too many requests/i.test(firstError)) {
      throw new ServiceException({ kind: 'rate-limited', message: firstError });
    }
    throw new ServiceException({ kind: 'upstream', status: 200, message: firstError });
  }

  const pairEntry = Object.entries(data.result ?? {}).find(([key]) => key !== 'last');
  const rows = parseOrThrow(KrakenOhlcRowsSchema, pairEntry?.[1], 'ohlc.fetchOhlc(ingress rows)');

  return normalizeKrakenOhlc(rows);
}

/**
 * USD-quoted candles for a chain's native asset, oldest first. The last candle
 * is the one still forming, so its high, low, close and volume change until
 * its interval ends.
 */
export async function fetchOhlc(
  chain: Chain,
  interval: CandleInterval,
  signal?: AbortSignal
): Promise<Candle[]> {
  const url = `${KRAKEN_OHLC_URL}?pair=${KRAKEN_USD_PAIR[chain]}&interval=${KRAKEN_INTERVAL_MINUTES[interval]}`;
  const res = await safeFetch(url, { signal });

  return parseKrakenOhlc(await res.json());
}

/** Kraken-backed implementation of the candle port. */
export const krakenCandleAdapter: CandleAdapter = {
  fetchOhlc,
};
