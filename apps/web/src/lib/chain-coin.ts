import { chainMeta, type Chain } from '@stackr/models';

export function chainCoinSrc(chain: Chain): string {
  return `/tokens/${chain}.svg`;
}

export function chainCoinLabel(chain: Chain): string {
  return `${chainMeta[chain].symbol} icon`;
}

export function chainStatusText(chain: Chain, connected: boolean): string {
  return `${chainMeta[chain].name}: ${connected ? 'connected' : 'not connected'}`;
}
