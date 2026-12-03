import type { ReactNode } from 'react';
import Link from 'next/link';
import type { Chain } from '@stackr/models';
import { getExplorerUrl } from '@stackr/services';

interface TxRowLinkProps {
  chain: Chain;
  hash: string;
  className: string;
  children: ReactNode;
}

/**
 * Bitcoin rows open Stackr's own transaction page. Other chains have no
 * in-app detail view yet, so they still open the chain's explorer in a new tab.
 */
export function TxRowLink({ chain, hash, className, children }: TxRowLinkProps) {
  if (chain === 'btc') {
    return (
      <Link href={`/tx/btc/${hash}`} className={className}>
        {children}
      </Link>
    );
  }
  return (
    <a
      href={getExplorerUrl(chain, 'tx', hash)}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
    >
      {children}
    </a>
  );
}
