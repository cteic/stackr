import { isDemoBtcTxid } from '@/lib/demo-portfolio';
import { getTransactionRowDestination } from '@/lib/transaction-row-destination';
import type { Chain } from '@stackr/models';
import Link from 'next/link';
import type { ReactNode } from 'react';

interface TxRowLinkProps {
  chain: Chain;
  hash: string;
  className: string;
  children: ReactNode;
  /**
   * Demo rows carry made-up hashes, so they render as plain rows. The one
   * exception is a known demo BTC txid, which links to its in-app detail page.
   */
  demo?: boolean;
}

export function DemoTxMarker() {
  return <span className="rounded-sm bg-muted px-1 text-xs text-muted-foreground">Demo</span>;
}

/**
 * Bitcoin rows open Stackr's own transaction page. Other chains have no
 * in-app detail view yet, so they still open the chain's explorer in a new tab.
 */
export function TxRowLink({ chain, hash, className, children, demo = false }: TxRowLinkProps) {
  if (demo) {
    if (chain === 'btc' && isDemoBtcTxid(hash)) {
      return (
        <Link href={`/tx/btc/${hash}`} className={className}>
          {children}
        </Link>
      );
    }
    return <div className={className}>{children}</div>;
  }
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
