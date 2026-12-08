import { getTransactionRowDestination } from '@/lib/transaction-row-destination';
import type { Chain } from '@stackr/models';
import Link from 'next/link';
import type { ReactNode } from 'react';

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
  const destination = getTransactionRowDestination(chain, hash);
  if (!destination.external) {
    return (
      <Link href={destination.href} className={className}>
        {children}
      </Link>
    );
  }
  return (
    <a
      href={destination.href}
      target={destination.target}
      rel={destination.rel}
      className={className}
    >
      {children}
    </a>
  );
}
