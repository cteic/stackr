'use client';

import { Header } from '@/components/header';
import type { BtcTxRowView, BtcTxDetailView as Detail } from '@stackr/features';
import { getMempoolTxUrl } from '@stackr/services';
import { Badge, Card, CopyButton } from '@stackr/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';

interface TxRowListProps {
  title: string;
  rows: BtcTxRowView[];
}

function TxRowList({ title, rows }: TxRowListProps) {
  return (
    <Card className="p-4">
      <h2 className="mb-3 text-sm font-semibold">
        {title} ({rows.length})
      </h2>
      <ul className="flex flex-col gap-2">
        {rows.map((row) => (
          <li
            key={row.key}
            className={`flex items-start justify-between gap-3 rounded-md p-2 text-xs ${row.isMine ? 'bg-primary/10 ring-1 ring-primary/40' : ''}`}
          >
            <span className="min-w-0 break-all font-mono">
              {row.label}
              {row.isMine && <span className="ml-2 font-sans text-primary">(yours)</span>}
            </span>
            <span className="shrink-0 font-mono">
              {row.amountText === null ? '-' : `${row.amountText} BTC`}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

interface TxStatusCardProps {
  view: Detail;
}

function TxStatusCard({ view }: TxStatusCardProps) {
  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center gap-2">
        {view.status.confirmed ? (
          <Badge variant="success">Confirmed</Badge>
        ) : (
          <Badge variant="warning">Unconfirmed · in mempool</Badge>
        )}
        {view.flags.rbf && <Badge variant="info">RBF</Badge>}
        {view.flags.segwit && <Badge>SegWit</Badge>}
        {view.flags.taproot && <Badge>Taproot</Badge>}
      </div>
      {view.status.confirmed && (
        <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
          <dt className="text-muted-foreground">Block</dt>
          <dd className="font-mono">{view.status.blockHeight}</dd>
          <dt className="text-muted-foreground">Time</dt>
          <dd>{view.status.blockTimeText}</dd>
          <dt className="text-muted-foreground">Confirmations</dt>
          <dd className="font-mono">{view.status.confirmations ?? '…'}</dd>
        </dl>
      )}
      {view.netEffect.direction === 'unknown' && (
        <p className="mt-3 text-sm text-muted-foreground">
          Net effect on your wallet: unavailable.
        </p>
      )}
      {view.netEffectText !== null && (
        <p className="mt-3 text-sm">
          Net effect on your wallet:{' '}
          <span
            className={`font-mono ${(view.netEffect.net ?? 0) >= 0 ? 'text-success' : 'text-destructive'}`}
          >
            {view.netEffectText} BTC
          </span>
        </p>
      )}
    </Card>
  );
}

interface TxFactsProps {
  view: Detail;
}

function TxFacts({ view }: TxFactsProps) {
  return (
    <Card className="p-4">
      <dl className="grid grid-cols-2 gap-2 text-sm">
        <dt className="text-muted-foreground">Fee</dt>
        <dd className="font-mono">
          {view.feeSats} sats ({view.feeText} BTC)
        </dd>
        <dt className="text-muted-foreground">Fee rate</dt>
        <dd className="font-mono">{view.feeRateText} sat/vB</dd>
        <dt className="text-muted-foreground">Virtual size</dt>
        <dd className="font-mono">{view.vsize} vB</dd>
        <dt className="text-muted-foreground">Weight</dt>
        <dd className="font-mono">{view.weight} WU</dd>
      </dl>
    </Card>
  );
}

interface BtcTxContentProps {
  view: Detail;
}

export function BtcTxContent({ view }: BtcTxContentProps) {
  return (
    <div className="flex flex-col gap-4">
      <TxStatusCard view={view} />
      <TxFacts view={view} />
      <TxRowList title="Inputs" rows={view.inputs} />
      <TxRowList title="Outputs" rows={view.outputs} />
    </div>
  );
}

interface BtcTxDetailViewProps {
  txid: string;
  validTxid: boolean;
  demo?: boolean;
  children: ReactNode;
}

export function BtcTxDetailView({ txid, validTxid, demo = false, children }: BtcTxDetailViewProps) {
  return (
    <>
      <Header />
      <main className="page-shell">
        <Link href="/" className="text-sm font-semibold text-primary">
          &larr; Back to Portfolio
        </Link>
        <h1 className="mt-6 text-2xl font-bold">Bitcoin transaction</h1>
        <div className="mb-4 mt-1 flex items-center gap-2">
          <span className="break-all font-mono text-xs text-muted-foreground">{txid}</span>
          {validTxid && <CopyButton text={txid} />}
        </div>
        {demo && (
          <div role="note" className="mb-4 border-l-2 border-warning bg-warning/5 p-3 text-sm">
            <span className="font-semibold">Demo transaction: not on chain.</span>{' '}
            <span className="text-muted-foreground">
              Sample data from the demo portfolio. No real coins moved.
            </span>
          </div>
        )}
        {children}
        {validTxid && (
          <a
            href={getMempoolTxUrl(txid)}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 inline-block text-xs text-muted-foreground underline"
          >
            View on mempool.space
          </a>
        )}
      </main>
    </>
  );
}
