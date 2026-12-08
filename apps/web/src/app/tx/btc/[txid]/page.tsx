import { BtcTxDetail } from '@/components/btc-tx-detail';
import { BtcTxidSchema } from '@stackr/models';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

interface BtcTxPageProps {
  params: Promise<{ txid: string }>;
}

export const metadata: Metadata = {
  title: 'Bitcoin transaction — Stackr',
  alternates: { canonical: null },
  robots: { index: false, follow: false },
};

export default async function BtcTxPage({ params }: BtcTxPageProps) {
  const { txid } = await params;
  const parsed = BtcTxidSchema.safeParse(txid);
  if (!parsed.success) notFound();
  return <BtcTxDetail txid={parsed.data} />;
}
