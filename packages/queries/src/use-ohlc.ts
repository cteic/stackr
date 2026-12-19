import type { Candle, CandleInterval, Chain } from '@stackr/models';
import { fetchKrakenTokenizedOhlc, fetchOhlc } from '@stackr/services';
import { queryOptions, useQuery } from '@tanstack/react-query';

import { queryKeys } from './keys.js';
import { retryRemoteRead, type RemoteReadError } from './retry.js';

export interface UseOhlcOptions {
  /** Skip the read entirely, for example while the chart is off screen. */
  enabled?: boolean;
}

/**
 * The query definition behind {@link useOhlc}, exported so the key, fetcher and
 * cadence can be exercised without rendering a component.
 *
 * Candles follow the price-history cadence: trusted for a minute, refetched
 * every five. Only the last candle changes between reads, because it is still
 * forming.
 */
export function ohlcQueryOptions(chain: Chain, interval: CandleInterval) {
  return queryOptions<Candle[], RemoteReadError>({
    queryKey: queryKeys.ohlc(chain, interval),
    queryFn: () => fetchOhlc(chain, interval),
    staleTime: 60_000,
    refetchInterval: 300_000,
    retry: retryRemoteRead,
  });
}

/**
 * USD-quoted OHLC candles for a chain's native asset, oldest first.
 *
 * The prices are in USD whatever display currency is selected, so a caller
 * showing another currency must convert or label the chart as USD.
 */
export function useOhlc(
  chain: Chain,
  interval: CandleInterval,
  { enabled = true }: UseOhlcOptions = {}
) {
  return useQuery({ ...ohlcQueryOptions(chain, interval), enabled });
}

export function tokenizedOhlcQueryOptions(symbol: string, interval: CandleInterval) {
  return queryOptions<Candle[], RemoteReadError>({
    queryKey: queryKeys.tokenizedOhlc(symbol, interval),
    queryFn: () => fetchKrakenTokenizedOhlc(symbol, interval),
    staleTime: 60_000,
    refetchInterval: 300_000,
    retry: retryRemoteRead,
  });
}

/** USD-quoted OHLC candles for a Kraken tokenized equity/ETF, oldest first. */
export function useTokenizedOhlc(
  symbol: string,
  interval: CandleInterval,
  { enabled = true }: UseOhlcOptions = {}
) {
  return useQuery({
    ...tokenizedOhlcQueryOptions(symbol, interval),
    enabled: enabled && symbol.length > 0,
  });
}
