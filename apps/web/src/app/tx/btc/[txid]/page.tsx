import type { Metadata } from 'next';
import { BtcTxDetail } from '@/components/btc-tx-detail';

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
  return <BtcTxDetail txid={txid} />;
}
