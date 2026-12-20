import type { Transaction } from '@stackr/models';
import { getExplorerUrl } from '@stackr/services';
import type { SignerChain } from '@stackr/signer';
import type { CSSProperties } from 'react';

import {
  filterExtensionActivity,
  formatExtensionActivityRow,
  type ActivityFilter,
} from './activity-view.js';

const FILTER_CHOICES: readonly ActivityFilter[] = ['all', 'btc', 'stx', 'eth', 'sol', 'sui'];

const CHAIN_COLORS: Record<SignerChain, string> = {
  btc: '#f7931a',
  stx: '#7f80ff',
  eth: '#849eff',
  sol: '#b97cff',
  sui: '#4da2ff',
};

const cardStyle: CSSProperties = {
  background: '#060606',
  border: '1px solid rgba(255,255,255,0.12)',
  padding: 12,
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
};

const primaryFilterBtnStyle: CSSProperties = {
  background: '#00d68f',
  color: '#000000',
  border: '1px solid #00d68f',
  padding: '4px 7px',
  fontSize: 10,
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: 0.6,
};

const secondaryFilterBtnStyle: CSSProperties = {
  background: '#121212',
  color: '#e8e8e8',
  border: '1px solid rgba(255,255,255,0.16)',
  padding: '4px 7px',
  fontSize: 10,
  textTransform: 'uppercase',
  letterSpacing: 0.5,
};

const mutedStyle: CSSProperties = { color: 'rgba(255,255,255,0.52)', fontSize: 11 };

function truncateHash(value: string): string {
  return value.length <= 16 ? value : `${value.slice(0, 8)}…${value.slice(-6)}`;
}

interface ActivityTransactionRowProps {
  tx: Transaction;
}

function ActivityTransactionRow({ tx }: ActivityTransactionRowProps) {
  const row = formatExtensionActivityRow(tx);
  const explorer = getExplorerUrl(tx.chain, 'tx', tx.hash);
  return (
    <div style={cardStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span
            style={{
              width: 7,
              height: 7,
              background: CHAIN_COLORS[row.chain],
              display: 'inline-block',
            }}
          />
          <span style={{ fontWeight: 600, fontSize: 12 }}>{row.directionLabel}</span>
        </div>
        <span style={{ color: row.directionColor, fontWeight: 600, fontSize: 12 }}>
          {row.amountDisplay}
        </span>
      </div>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          ...mutedStyle,
        }}
      >
        <span>
          {tx.confirmed ? 'Confirmed' : 'Pending'} · {new Date(tx.timestamp).toLocaleDateString()}
        </span>
        <a
          href={explorer}
          target="_blank"
          rel="noreferrer"
          style={{ color: '#00d68f', textDecoration: 'underline' }}
        >
          {truncateHash(tx.hash)}
        </a>
      </div>
    </div>
  );
}

export interface ExtensionActivityPanelProps {
  activity: readonly Transaction[];
  filter: ActivityFilter;
  loading: boolean;
  error: string | null;
  /** Chains whose activity could not be loaded this time. */
  failedChains: readonly SignerChain[];
  onSelectFilter: (filter: ActivityFilter) => void;
  onRefresh: () => void;
}

interface ActivityListBodyProps {
  visible: readonly Transaction[];
  totalCount: number;
  loading: boolean;
  error: string | null;
}

function ActivityListBody({ visible, totalCount, loading, error }: ActivityListBodyProps) {
  if (loading && totalCount === 0) {
    return <div style={{ ...cardStyle, ...mutedStyle }}>Loading recent activity…</div>;
  }
  if (visible.length === 0 && error === null) {
    return (
      <div style={{ ...cardStyle, ...mutedStyle }}>
        No recent transactions found for this filter.
      </div>
    );
  }
  return (
    <>
      {visible.map((tx) => (
        <ActivityTransactionRow key={`${tx.chain}:${tx.hash}`} tx={tx} />
      ))}
    </>
  );
}

export function ExtensionActivityPanel({
  activity,
  filter,
  loading,
  error,
  failedChains,
  onSelectFilter,
  onRefresh,
}: ExtensionActivityPanelProps) {
  const visible = filterExtensionActivity(activity, filter);
  const failedInView = failedChains.filter((chain) => filter === 'all' || filter === chain);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}
      >
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {FILTER_CHOICES.map((choice) => (
            <button
              key={choice}
              style={filter === choice ? primaryFilterBtnStyle : secondaryFilterBtnStyle}
              onClick={() => onSelectFilter(choice)}
            >
              {choice.toUpperCase()}
            </button>
          ))}
        </div>
        <button style={secondaryFilterBtnStyle} disabled={loading} onClick={onRefresh}>
          {loading ? '…' : 'Refresh'}
        </button>
      </div>

      {error !== null ? (
        <div style={{ ...cardStyle, borderColor: '#ff5247', color: '#ff5247', fontSize: 11 }}>
          {error}
        </div>
      ) : null}

      {failedInView.map((chain) => (
        <div
          key={chain}
          style={{ ...cardStyle, borderColor: '#f5a623', color: '#f5a623', fontSize: 11 }}
        >
          Could not load {chain.toUpperCase()} activity. Other chains are shown. Use Refresh to try
          again.
        </div>
      ))}

      <ActivityListBody
        visible={visible}
        totalCount={activity.length}
        loading={loading}
        error={error}
      />
    </div>
  );
}
