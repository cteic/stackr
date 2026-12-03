'use client';

import Link from 'next/link';
import { useAtomValue } from 'jotai';
import { BtcTxidSchema } from '@stackr/models';
import { useBtcTipHeight, useBtcTransaction } from '@stackr/queries';
import { createBtcTxDetailView, type BtcTxRowView } from '@stackr/features';
import { getMempoolTxUrl } from '@stackr/services';
import { Badge, Card, CopyButton, Skeleton } from '@stackr/ui';
import { Header } from '@/components/header';
import { walletsAtom } from '@/lib/wallet-store';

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
        {rows.map(row => (
          <li
            key={row.key}
            data-mine={row.isMine ? 'true' : undefined}
            className={`flex items-start justify-between gap-3 rounded-md p-2 text-xs ${row.isMine ? 'bg-primary/10 ring-1 ring-primary/40' : ''}`}
          >
            <span className="min-w-0 break-all font-mono">
              {row.label}
              {row.isMine && <span className="ml-2 font-sans text-primary">(yours)</span>}
            </span>
            <span className="shrink-0 font-mono">
              {row.amountText === null ? '—' : `${row.amountText} BTC`}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

interface BtcTxDetailProps {
  txid: string;
}

export function BtcTxDetail({ txid }: BtcTxDetailProps) {
  const validTxid = BtcTxidSchema.safeParse(txid).success;
  const tx = useBtcTransaction(validTxid ? txid : '');
  const tip = useBtcTipHeight();
  const wallets = useAtomValue(walletsAtom);
  const watched = wallets.filter(w => w.chain === 'btc').map(w => w.address);

  let body;
  if (!validTxid) {
    body = <p className="text-destructive">Invalid transaction id.</p>;
  } else if (tx.isError) {
    body = <p className="text-destructive">Could not load this transaction.</p>;
  } else if (!tx.data) {
    body = <Skeleton width="100%" height={240} />;
  } else {
    const view = createBtcTxDetailView(tx.data, watched, tip.data ?? null);
    body = (
      <div className="flex flex-col gap-4">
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
              <dd>{new Date(view.status.blockTime).toLocaleString()}</dd>
              <dt className="text-muted-foreground">Confirmations</dt>
              <dd className="font-mono">{view.status.confirmations ?? '…'}</dd>
            </dl>
          )}
          {view.netEffectText !== null && (
            <p className="mt-3 text-sm">
              Net effect on your wallet:{' '}
              <span
                className={`font-mono ${view.netEffect.net >= 0 ? 'text-success' : 'text-destructive'}`}
              >
                {view.netEffectText} BTC
              </span>
            </p>
          )}
        </Card>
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
        <TxRowList title="Inputs" rows={view.inputs} />
        <TxRowList title="Outputs" rows={view.outputs} />
      </div>
    );
  }

  return (
    <>
      <Header />
      <main className="mx-auto max-w-3xl px-4 py-6">
        <Link href="/" className="text-sm font-semibold text-primary">
          &larr; Back to Portfolio
        </Link>
        <h1 className="mt-6 text-2xl font-bold">Bitcoin transaction</h1>
        <div className="mb-4 mt-1 flex items-center gap-2">
          <span className="break-all font-mono text-xs text-muted-foreground">{txid}</span>
          {validTxid && <CopyButton text={txid} />}
        </div>
        {body}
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
