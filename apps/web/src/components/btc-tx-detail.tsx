'use client';

import { DEMO_BTC_TIP_HEIGHT, getDemoBtcTransaction, isDemoBtcTxid } from '@/lib/demo-portfolio';
import { walletsAtom } from '@/lib/wallet-store';
import { createBtcTxDetailView } from '@stackr/features';
import { BtcTxidSchema } from '@stackr/models';
import { useBtcTipHeight, useBtcTransaction } from '@stackr/queries';
import { Skeleton } from '@stackr/ui';
import { useAtomValue } from 'jotai';

import { BtcTxContent, BtcTxDetailView } from './btc-tx-detail-view';

interface BtcTxDetailProps {
  txid: string;
}

export function BtcTxDetail({ txid }: BtcTxDetailProps) {
  const validTxid = BtcTxidSchema.safeParse(txid).success;
  const demoTx = validTxid && isDemoBtcTxid(txid) ? getDemoBtcTransaction(txid) : undefined;
  const tx = useBtcTransaction(validTxid && !demoTx ? txid : '');
  const tip = useBtcTipHeight();
  const wallets = useAtomValue(walletsAtom);
  const watched = wallets.filter((w) => w.chain === 'btc').map((w) => w.address);

  let body;
  if (!validTxid) body = <p className="text-destructive">Invalid transaction id.</p>;
  else if (demoTx) {
    body = <BtcTxContent view={createBtcTxDetailView(demoTx, watched, DEMO_BTC_TIP_HEIGHT)} />;
  } else if (tx.isError)
    body = <p className="text-destructive">Could not load this transaction.</p>;
  else if (!tx.data) body = <Skeleton width="100%" height={240} />;
  else body = <BtcTxContent view={createBtcTxDetailView(tx.data, watched, tip.data ?? null)} />;

  return (
    <BtcTxDetailView txid={txid} validTxid={validTxid && !demoTx} demo={demoTx !== undefined}>
      {body}
    </BtcTxDetailView>
  );
}
