import type { PriceHistoryPoint } from '@stackr/models';
import { fetchBtcLongHistory } from '@stackr/services';
import { queryOptions, useQuery } from '@tanstack/react-query';

import { queryKeys } from './keys.js';
import { retryRemoteRead, type RemoteReadError } from './retry.js';

const DAY_MS = 86_400_000;

export interface UseBtcLongHistoryOptions {
  /** Skip the read entirely, for example until the chart is shown. */
  enabled?: boolean;
}

/**
 * The query definition behind {@link useBtcLongHistory}, exported so the key,
 * fetcher and cadence can be exercised without rendering a component.
 *
 * The series gains one point a day, so it is trusted for 24 hours, kept in the
 * cache for as long, and never polled.
 */
export function btcLongHistoryQueryOptions() {
  return queryOptions<PriceHistoryPoint[], RemoteReadError>({
    queryKey: queryKeys.btcLongHistory(),
    queryFn: () => fetchBtcLongHistory(),
    staleTime: DAY_MS,
    gcTime: DAY_MS,
    retry: retryRemoteRead,
  });
}

/**
 * The USD price of BTC from its first traded day to today, oldest first:
 * weekly points for everything older than two years, daily for the last two.
 */
export function useBtcLongHistory({ enabled = true }: UseBtcLongHistoryOptions = {}) {
  return useQuery({ ...btcLongHistoryQueryOptions(), enabled });
}
