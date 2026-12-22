import { useActivityState } from '@/lib/controllers/activity-controller-provider';
import { getDemoActivities, isDemoAddress } from '@/lib/demo-portfolio';
import type { ActivityStatus } from '@stackr/controllers';
import { ChainSchema } from '@stackr/models';
import type { Activity, Chain, Wallet } from '@stackr/models';
import { useMemo } from 'react';

export const ACTIVITY_FILTERS = ['all', 'in', 'out'] as const;
export type ActivityFilter = (typeof ACTIVITY_FILTERS)[number];

/**
 * Sample rows and the controller's feed as one newest-first list.
 *
 * With no sample rows the controller's own order is returned untouched. The
 * sort is stable, so two rows with the same timestamp keep their order.
 */
export function mergeActivities(demoItems: Activity[], items: Activity[]): Activity[] {
  if (demoItems.length === 0) return items;
  return [...demoItems, ...items].sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );
}

/**
 * Narrow the complete list by direction. A row whose direction is unknown is
 * neither in nor out, so it shows under All only and is never guessed into
 * one side.
 */
export function filterActivities(entries: Activity[], filter: ActivityFilter): Activity[] {
  if (filter === 'all') return entries;
  const wanted = filter === 'in' ? 'incoming' : 'outgoing';
  return entries.filter((entry) => entry.direction === wanted);
}

export function countUnknownDirection(entries: Activity[]): number {
  return entries.filter((entry) => entry.direction === 'unknown').length;
}

export interface MergedActivity {
  entries: Activity[];
  status: ActivityStatus;
}

type WalletRef = Pick<Wallet, 'chain' | 'address'>;

/** The sample wallets in a set as one string, so a memo can depend on a value. */
export function demoWalletKey(wallets: readonly WalletRef[]): string {
  return wallets
    .filter((wallet) => isDemoAddress(wallet.chain, wallet.address))
    .map((wallet) => `${wallet.chain}:${wallet.address}`)
    .join('|');
}

function walletsFromKey(key: string): WalletRef[] {
  if (key === '') return [];
  return key.split('|').flatMap<{ chain: Chain; address: string }>((entry) => {
    const separator = entry.indexOf(':');
    const chain = ChainSchema.safeParse(entry.slice(0, separator));
    return chain.success ? [{ chain: chain.data, address: entry.slice(separator + 1) }] : [];
  });
}

/**
 * The full activity list for a wallet set: the dashboard takes its first
 * eight rows and the Activity page shows them all. Sample rows are dated
 * relative to now, so the merge is memoised to keep their timestamps and the
 * row order fixed between renders. The memo depends on the sample wallets as
 * a string because callers build a fresh wallet array on every render.
 */
export function useMergedActivity(wallets: readonly WalletRef[]): MergedActivity {
  const { items, status } = useActivityState();
  const demoKey = demoWalletKey(wallets);
  const entries = useMemo(
    () => mergeActivities(getDemoActivities(walletsFromKey(demoKey)), items),
    [demoKey, items]
  );
  return { entries, status };
}
