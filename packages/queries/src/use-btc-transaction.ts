import type { BtcTransaction } from '@stackr/models';
import { fetchBtcTipHeight, fetchBtcTransaction } from '@stackr/services';
import { useQuery } from '@tanstack/react-query';

import { queryKeys } from './keys.js';
import { retryRemoteRead, type RemoteReadError } from './retry.js';

/**
 * One Bitcoin transaction in full. A confirmed transaction never changes, so it
 * is cached indefinitely. An unconfirmed one polls every 30s so the page flips
 * to "Confirmed" without a reload.
 */
export function useBtcTransaction(txid: string) {
  return useQuery<BtcTransaction, RemoteReadError>({
    queryKey: queryKeys.btcTransaction(txid),
    queryFn: () => fetchBtcTransaction(txid),
    enabled: txid.length > 0,
    staleTime: (query) => (query.state.data?.status.confirmed ? Infinity : 15_000),
    refetchInterval: (query) => (query.state.data?.status.confirmed ? false : 30_000),
    retry: retryRemoteRead,
  });
}

/** Chain tip height, for the confirmation count. A block lands every ~10 minutes. */
export function useBtcTipHeight() {
  return useQuery<number, RemoteReadError>({
    queryKey: queryKeys.btcTipHeight(),
    queryFn: fetchBtcTipHeight,
    staleTime: 60_000,
    refetchInterval: 60_000,
    retry: retryRemoteRead,
  });
}
