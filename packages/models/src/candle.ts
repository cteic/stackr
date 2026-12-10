import { z } from 'zod';

/**
 * The candle widths the app charts. Each one is a fixed-width bucket, so a
 * series at one interval has evenly spaced `time` values.
 */
export const CandleIntervalSchema = z.enum(['15m', '1h', '4h', '1d', '1w']);

export type CandleInterval = z.infer<typeof CandleIntervalSchema>;

/**
 * One OHLC candle. Every price is quoted in USD, whatever display currency the
 * rest of the app is showing.
 *
 * `time` is the start of the candle's bucket in Unix milliseconds. `volume` is
 * in units of the base asset (BTC for a BTC/USD candle) and is absent when the
 * source does not report it.
 */
export const CandleSchema = z.object({
  time: z.number(),
  open: z.number(),
  high: z.number(),
  low: z.number(),
  close: z.number(),
  volume: z.number().optional(),
});

export type Candle = z.infer<typeof CandleSchema>;
