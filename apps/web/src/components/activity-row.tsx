import { ChainCoin } from '@/components/chain-coin';
import { DemoTxMarker, TxRowLink } from '@/components/tx-row-link';
import { isDemoAddress } from '@/lib/demo-portfolio';
import { maskFiat } from '@/lib/mask-fiat';
import type { Activity } from '@stackr/models';
import { chainMeta } from '@stackr/models';
import { formatCoinAmount, formatUtcDate, formatUtcDateTime } from '@stackr/services';

function formatRelativeTime(isoDate: string): string {
  const diff = Date.now() - new Date(isoDate).getTime();
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return formatUtcDate(isoDate);
}

const ROW_CLASS =
  'flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-md p-3 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background';

/** The sign in front of an amount. An unknown direction gets none. */
function amountSign(direction: Activity['direction']): string {
  if (direction === 'incoming') return '+';
  if (direction === 'outgoing') return '−';
  return '';
}

function directionLabel(direction: Activity['direction']): string {
  if (direction === 'incoming') return '↓ Received';
  if (direction === 'outgoing') return '↑ Sent';
  return 'Direction unavailable';
}

function directionClass(direction: Activity['direction']): string {
  if (direction === 'incoming') return 'text-success';
  if (direction === 'outgoing') return 'text-destructive';
  return 'text-muted-foreground';
}

export interface ActivityRowProps {
  activity: Activity;
  hideBalance?: boolean;
  /** `relative` reads "3h ago". `absolute` is a fixed UTC date and time. */
  time?: 'relative' | 'absolute';
}

/** One activity entry, shared by the dashboard panel and the Activity page. */
export function ActivityRow({
  activity,
  hideBalance = false,
  time = 'relative',
}: ActivityRowProps) {
  const chain = activity.source;
  const meta = chainMeta[chain];
  const received = activity.direction === 'incoming';
  const demo = isDemoAddress(chain, activity.wallet);
  const amountText =
    activity.amount === null
      ? 'Amount unavailable'
      : maskFiat(
          `${amountSign(activity.direction)}${formatCoinAmount(activity.amount)} ${meta.symbol}`,
          hideBalance
        );
  return (
    <li>
      <TxRowLink chain={chain} hash={activity.hash} demo={demo} className={ROW_CLASS}>
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <ChainCoin chain={chain} size={24} label={`${chain.toUpperCase()} icon`} />
          <span className={`text-sm font-medium ${directionClass(activity.direction)}`}>
            {directionLabel(activity.direction)}
          </span>
          {!activity.confirmed && (
            <span className="rounded-sm bg-warning/15 px-1 text-xs text-warning">Pending</span>
          )}
          {demo && <DemoTxMarker />}
        </span>
        <span className="flex min-w-0 flex-wrap items-center justify-between gap-2 sm:gap-3">
          <span
            className={`break-all font-mono text-xs tabular-nums ${received ? 'text-success' : 'text-foreground'}`}
          >
            {amountText}
          </span>
          {time === 'absolute' ? (
            <time dateTime={activity.timestamp} className="text-xs text-muted-foreground">
              {formatUtcDateTime(activity.timestamp)}
            </time>
          ) : (
            <span className="text-xs text-muted-foreground">
              {formatRelativeTime(activity.timestamp)}
            </span>
          )}
        </span>
      </TxRowLink>
    </li>
  );
}
