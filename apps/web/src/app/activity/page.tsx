'use client';

import { ActivityRow } from '@/components/activity-row';
import { Header } from '@/components/header';
import { Segmented } from '@/components/tour/tour-ui';
import { buildConnectedWallets } from '@/lib/connected-wallets';
import { useRefreshActivity } from '@/lib/controllers/activity-controller-provider';
import { isDemoAddress } from '@/lib/demo-portfolio';
import {
  countUnknownDirection,
  filterActivities,
  useMergedActivity,
  type ActivityFilter,
} from '@/lib/merged-activity';
import { hideBalanceAtom } from '@/lib/settings-store';
import { connectedAddressesAtom, walletsAtom } from '@/lib/wallet-store';
import type { Activity } from '@stackr/models';
import { Button, Card, Skeleton } from '@stackr/ui';
import { useAtomValue } from 'jotai';
import Link from 'next/link';
import { useState } from 'react';

const FILTER_OPTIONS: { value: ActivityFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'in', label: 'In' },
  { value: 'out', label: 'Out' },
];

const EMPTY_FILTER_TEXT: Record<ActivityFilter, string> = {
  all: 'No transactions found yet.',
  in: 'No incoming transactions in this list.',
  out: 'No outgoing transactions in this list.',
};

function plural(count: number, one: string, many: string): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

/**
 * What the failure alert says about the rows still listed. Sample rows never
 * come from a network. Any other row was loaded before the failed refresh.
 */
function failedRowsNote(entries: Activity[]): string {
  if (entries.length === 0) return '';
  const sampleCount = entries.filter((entry) => isDemoAddress(entry.chain, entry.wallet)).length;
  if (sampleCount === entries.length) return ' The rows below are sample entries only.';
  const stale = ' The list could not be refreshed, so the rows below may be out of date.';
  return sampleCount === 0 ? stale : `${stale} Rows marked Demo are sample entries.`;
}

export default function ActivityPage() {
  const wallets = useAtomValue(walletsAtom);
  const connectedAddresses = useAtomValue(connectedAddressesAtom);
  const hideBalance = useAtomValue(hideBalanceAtom);
  const [filter, setFilter] = useState<ActivityFilter>('all');
  const refresh = useRefreshActivity();

  // The same wallet set as the dashboard panel, so both read one feed.
  const allWallets = [...wallets, ...buildConnectedWallets(wallets, connectedAddresses)];
  const { entries, status } = useMergedActivity(allWallets);

  // The feed also reads connected chains that add no wallet card, so a
  // connected address or a listed row counts as a source on its own.
  const hasSource =
    allWallets.length > 0 ||
    Object.values(connectedAddresses).some((addresses) => addresses.length > 0) ||
    entries.length > 0;

  const shown = filterActivities(entries, filter);
  const unknownCount = countUnknownDirection(entries);
  const failed = status === 'error';
  const loading = (status === 'loading' || status === 'idle') && entries.length === 0;

  return (
    <>
      <Header />
      <main className="page-shell flex flex-1 flex-col">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold">Activity</h1>
            {entries.length > 0 && (
              <p className="mt-1 text-sm text-muted-foreground" data-testid="activity-count">
                Showing {String(shown.length)} of {plural(entries.length, 'entry', 'entries')} ·
                newest first · times in UTC
              </p>
            )}
          </div>
          {hasSource && (
            <Segmented
              label="Direction"
              options={FILTER_OPTIONS}
              value={filter}
              onChange={setFilter}
            />
          )}
        </div>

        {!hasSource ? (
          <div className="w-full rounded-lg border border-dashed px-6 py-12 text-center text-muted-foreground">
            <p className="mb-2 text-base">No activity to show</p>
            <p className="text-sm">
              Activity comes from the wallets you watch or connect.{' '}
              <Link
                href="/wallet/add"
                className="rounded-sm text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                Add a wallet
              </Link>
            </p>
          </div>
        ) : (
          <>
            {failed && (
              <div
                role="alert"
                className="mb-4 flex flex-wrap items-center justify-between gap-2 border border-warning/40 bg-warning/5 p-3 text-sm"
              >
                <span>
                  Activity could not be loaded from any network.
                  {failedRowsNote(entries)}
                </span>
                <Button variant="outline" size="sm" onClick={refresh}>
                  Retry
                </Button>
              </div>
            )}
            {unknownCount > 0 && (
              <p className="mb-4 text-sm text-muted-foreground" data-testid="activity-unknown">
                {plural(unknownCount, 'entry has', 'entries have')} an unknown direction. They are
                listed under All only, never counted as in or out.
              </p>
            )}
            <Card className="overflow-hidden">
              <div className="p-2">
                {loading && (
                  <div role="status" aria-label="Loading activity" className="flex flex-col gap-2">
                    {Array.from({ length: 6 }).map((_, i) => (
                      <Skeleton key={i} width="100%" height={40} />
                    ))}
                  </div>
                )}
                {!loading && shown.length === 0 && !(failed && entries.length === 0) && (
                  <p className="py-4 text-center text-sm text-muted-foreground">
                    {EMPTY_FILTER_TEXT[entries.length === 0 ? 'all' : filter]}
                  </p>
                )}
                {failed && entries.length === 0 && (
                  <p className="py-4 text-center text-sm text-muted-foreground">
                    Nothing to show until the retry succeeds.
                  </p>
                )}
                {shown.length > 0 && (
                  <ul aria-label="Activity" className="flex flex-col">
                    {shown.map((activity) => (
                      <ActivityRow
                        key={`${activity.source}:${activity.hash}`}
                        activity={activity}
                        hideBalance={hideBalance}
                        time="absolute"
                      />
                    ))}
                  </ul>
                )}
              </div>
            </Card>
          </>
        )}
      </main>
    </>
  );
}
