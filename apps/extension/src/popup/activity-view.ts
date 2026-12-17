import { chainMeta, type Transaction } from '@stackr/models';
import type { SignerChain } from '@stackr/signer';

export type ActivityFilter = 'all' | SignerChain;

export interface ExtensionActivityRowView {
  key: string;
  chain: SignerChain;
  symbol: string;
  directionLabel: string;
  directionColor: string;
  amountDisplay: string;
  hash: string;
  timestamp: string;
}

export function filterExtensionActivity(
  items: readonly Transaction[],
  filter: ActivityFilter
): Transaction[] {
  if (filter === 'all') return [...items];
  return items.filter((tx) => tx.chain === filter);
}

export function formatExtensionActivityRow(tx: Transaction): ExtensionActivityRowView {
  const meta = chainMeta[tx.chain];
  let directionColor = 'rgba(255,255,255,0.6)';
  let directionPrefix = '';
  if (tx.type === 'receive') {
    directionColor = '#00d68f';
    directionPrefix = '+';
  } else if (tx.type === 'send') {
    directionColor = '#ff5247';
    directionPrefix = '-';
  }

  return {
    key: `${tx.chain}:${tx.hash}`,
    chain: tx.chain,
    symbol: meta.symbol,
    directionLabel: `${tx.type.toUpperCase()} · ${meta.symbol}`,
    directionColor,
    amountDisplay: tx.amount !== null ? `${directionPrefix}${tx.amount} ${meta.symbol}` : '-',
    hash: tx.hash,
    timestamp: tx.timestamp,
  };
}
