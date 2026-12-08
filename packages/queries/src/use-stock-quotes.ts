import { fetchStockQuotes } from '@stackr/services';
import { useQuery } from '@tanstack/react-query';

import { queryKeys } from './keys.js';

export function useStockQuotes(symbols: string[]) {
  return useQuery({
    queryKey: queryKeys.stockQuotes(symbols),
    queryFn: () => fetchStockQuotes(symbols),
    enabled: symbols.length > 0,
    staleTime: 5 * 60_000,
    refetchInterval: 15 * 60_000,
  });
}
