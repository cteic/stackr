import type { Chain } from '@stackr/models';
import { getExplorerUrl } from '@stackr/services';

type TransactionRowDestination =
  | { external: false; href: string }
  | { external: true; href: string; target: '_blank'; rel: 'noopener noreferrer' };

export function getTransactionRowDestination(
  chain: Chain,
  hash: string,
): TransactionRowDestination {
  return chain === 'btc'
    ? { external: false, href: `/tx/btc/${encodeURIComponent(hash)}` }
    : {
        external: true,
        href: getExplorerUrl(chain, 'tx', hash),
        target: '_blank',
        rel: 'noopener noreferrer',
      };
}
