import type { Chain } from '@stackr/models';

import { formatRelativeTime, formatSignedAmount, HIDDEN_VALUE, truncateAddress } from '../format';
import { Col, Label, Panel, Row, Value } from '../primitives';
import { Badge } from './badge';
import { ChainBadge } from './chain-badge';

export interface ActivityItem {
  id: string;
  chain: Chain;
  direction: 'send' | 'receive' | 'unknown';
  /** Display-ready decimal amount, or `null` when the chain adapter could not decode it. */
  amount: string | null;
  symbol: string;
  /** ISO timestamp of the transaction. */
  timestamp: string;
  status: 'pending' | 'confirmed' | 'failed';
  counterparty?: string;
}

export interface ActivityRowProps {
  item: ActivityItem;
  /** Clock input for relative timestamps — pass `new Date()` at render time. */
  now: Date;
  hidden?: boolean;
}

function statusTone(status: ActivityItem['status'], direction: ActivityItem['direction']) {
  if (status === 'failed') {
    return 'negative';
  }
  if (status === 'pending') {
    return 'warning';
  }
  if (direction === 'unknown') {
    return 'muted';
  }
  return direction === 'receive' ? 'positive' : 'default';
}

function formatActivityAmount(item: ActivityItem, hidden: boolean): string {
  if (hidden) return HIDDEN_VALUE;
  if (item.amount === null) return 'Amount unavailable';
  if (item.direction === 'unknown') return `${item.amount} ${item.symbol}`;
  return formatSignedAmount(item.direction, item.amount, item.symbol);
}

export function ActivityRow({ item, now, hidden = false }: ActivityRowProps) {
  return (
    <Row
      justifyContent="space-between"
      paddingVertical="$3"
      gap="$3"
      borderBottomWidth={1}
      borderBottomColor="$border"
    >
      <Col gap="$1" flexShrink={1}>
        <ChainBadge chain={item.chain} />
        {item.counterparty !== undefined && item.counterparty !== '' ? (
          <Label>
            {item.direction === 'receive' ? 'from' : item.direction === 'send' ? 'to' : 'peer'}{' '}
            {truncateAddress(item.counterparty)}
          </Label>
        ) : null}
      </Col>
      <Col gap="$1" alignItems="flex-end">
        <Value tone={statusTone(item.status, item.direction)}>
          {formatActivityAmount(item, hidden)}
        </Value>
        {item.status === 'confirmed' ? (
          <Label>{formatRelativeTime(item.timestamp, now)}</Label>
        ) : (
          <Badge tone={item.status === 'failed' ? 'danger' : 'warning'}>{item.status}</Badge>
        )}
      </Col>
    </Row>
  );
}

export interface ActivityListProps {
  items: ActivityItem[];
  now: Date;
  hidden?: boolean;
  emptyMessage?: string;
}

/** The wallet's second surface: a flat, newest-first transaction feed. */
export function ActivityList({
  items,
  now,
  hidden = false,
  emptyMessage = 'No activity yet',
}: ActivityListProps) {
  if (items.length === 0) {
    return (
      <Panel alignItems="center" paddingVertical="$8">
        <Label>{emptyMessage}</Label>
      </Panel>
    );
  }

  return (
    <Panel paddingVertical="$1">
      {items.map((item) => (
        <ActivityRow key={item.id} item={item} now={now} hidden={hidden} />
      ))}
    </Panel>
  );
}
