'use client';

import { ChainCoin } from '@/components/chain-coin';
import { DemoTxMarker, TxRowLink } from '@/components/tx-row-link';
import { useActivityState } from '@/lib/controllers/activity-controller-provider';
import { getDemoActivities, isDemoAddress } from '@/lib/demo-portfolio';
import { maskFiat } from '@/lib/mask-fiat';
import type { Wallet } from '@stackr/models';
import { chainMeta } from '@stackr/models';
import { formatCoinAmount } from '@stackr/services';
import { Card, Skeleton } from '@stackr/ui';

function formatRelativeTime(isoDate: string): string {
  const diff = Date.now() - new Date(isoDate).getTime();
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(isoDate).toLocaleDateString();
}

const ROW_CLASS =
  'flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-md p-3 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background';

/**
 * A thin mirror of the ActivityController's merged feed, combined with any
 * synthetic demo activities so demo wallets never need live API keys.
 */
export function RecentActivity({
  wallets,
  hideBalance = false,
}: {
  wallets: Wallet[];
  hideBalance?: boolean;
}) {
  const { items, status } = useActivityState();

  if (wallets.length === 0) return null;

  const demoItems = getDemoActivities(wallets);
  const merged =
    demoItems.length === 0
      ? items
      : [...demoItems, ...items].sort(
          (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
        );

  const entries = merged.slice(0, 8);
  const stillLoading = (status === 'loading' || status === 'idle') && entries.length === 0;

  return (
    <Card className="mt-4 overflow-hidden">
      <h2 className="border-b p-4 text-sm font-semibold">Recent activity</h2>
      <div className="p-2">
        {stillLoading ? (
          <div className="flex flex-col gap-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} width="100%" height={40} />
            ))}
          </div>
        ) : entries.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">
            No transactions found yet.
          </p>
        ) : (
          <ul className="flex flex-col">
            {entries.map((activity) => {
              const chain = activity.source;
              const meta = chainMeta[chain];
              const received = activity.direction === 'incoming';
              const unknown = activity.direction === 'unknown';
              const demo = isDemoAddress(chain, activity.wallet);
              const amountText =
                activity.amount === null
                  ? 'Amount unavailable'
                  : maskFiat(
                      `${received ? '+' : '−'}${formatCoinAmount(activity.amount)} ${meta.symbol}`,
                      hideBalance
                    );
              return (
                <li key={`${chain}:${activity.hash}`}>
                  <TxRowLink chain={chain} hash={activity.hash} demo={demo} className={ROW_CLASS}>
                    <span className="flex min-w-0 flex-wrap items-center gap-2">
                      <ChainCoin chain={chain} size={24} label={`${chain.toUpperCase()} icon`} />
                      <span
                        className={`text-sm font-medium ${unknown ? 'text-muted-foreground' : received ? 'text-success' : 'text-destructive'}`}
                      >
                        {unknown ? 'Direction unavailable' : received ? '↓ Received' : '↑ Sent'}
                      </span>
                      {!activity.confirmed && (
                        <span className="rounded-sm bg-warning/15 px-1 text-xs text-warning">
                          Pending
                        </span>
                      )}
                      {demo && <DemoTxMarker />}
                    </span>
                    <span className="flex min-w-0 flex-wrap items-center justify-between gap-2 sm:gap-3">
                      <span
                        className={`break-all font-mono text-xs tabular-nums ${received ? 'text-success' : 'text-foreground'}`}
                      >
                        {amountText}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {formatRelativeTime(activity.timestamp)}
                      </span>
                    </span>
                  </TxRowLink>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Card>
  );
}
