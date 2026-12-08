import { chainMeta, type Chain } from '@stackr/models';

export function formatChainSymbols(chains: readonly Chain[]): string {
  return chains.map((chain) => chainMeta[chain].symbol).join(' · ');
}
