import { useQuery } from '@tanstack/react-query';

// The viem client loads on first lookup rather than with the page: ENS names
// arrive after first paint anyway, and viem is the heaviest part of the
// dashboard's first-load JS.
function loadEnsClient() {
  return import('./ens-client');
}

export function useEnsName(address?: `0x${string}`) {
  return useQuery({
    queryKey: ['ens', 'name', address],
    queryFn: async () => {
      if (!address) return null;
      const { lookupEnsName } = await loadEnsClient();
      return lookupEnsName(address);
    },
    enabled: !!address,
    staleTime: 5 * 60 * 1000,
  });
}

export function useEnsAddress(name?: string) {
  return useQuery({
    queryKey: ['ens', 'address', name],
    queryFn: async () => {
      if (!name) return null;
      const { lookupEnsAddress } = await loadEnsClient();
      return lookupEnsAddress(name);
    },
    enabled: !!name && name.endsWith('.eth'),
    staleTime: 5 * 60 * 1000,
  });
}
