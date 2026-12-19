import { Header } from '@/components/header';
import type { Metadata } from 'next';
import Link from 'next/link';

import { LightningReceiptView } from './lightning-receipt-view';

export const metadata: Metadata = {
  title: 'Lightning receipts | Stackr Labs',
};

export default function LightningReceiptsPage() {
  return (
    <>
      <Header />
      <main className="page-shell flex flex-col gap-5">
        <Link href="/labs" className="w-fit rounded-sm text-sm text-muted-foreground underline">
          &larr; Back to Stackr Labs
        </Link>
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-primary">
            Stackr Labs · Lightning
          </p>
          <h1 className="mt-2 text-2xl font-bold sm:text-3xl">Lightning receipts</h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Review payment amounts, fees and outcomes without connecting a wallet. Receipt files
            stay in this tab and are cleared on refresh. Do not include keys, credentials or other
            secrets.
          </p>
        </div>
        <LightningReceiptView />
      </main>
    </>
  );
}
