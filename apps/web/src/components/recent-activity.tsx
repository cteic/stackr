'use client';

import { ActivityRow } from '@/components/activity-row';
import { useMergedActivity } from '@/lib/merged-activity';
import type { Wallet } from '@stackr/models';
import { Card, Skeleton } from '@stackr/ui';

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
  const { entries: merged, status } = useMergedActivity(wallets);

  if (wallets.length === 0) return null;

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
            {entries.map((activity) => (
              <ActivityRow
                key={`${activity.source}:${activity.hash}`}
                activity={activity}
                hideBalance={hideBalance}
              />
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
