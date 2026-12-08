import type { Metadata } from 'next';
import Link from 'next/link';

import { LightningReceiptView } from './lightning-receipt-view';

export const metadata: Metadata = {
  title: 'Lightning receipts | Stackr Labs',
};

export default function LightningReceiptsPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-5 py-7">
      <Link href="/labs" className="w-fit rounded-sm text-sm text-muted-foreground underline">
        Back to Stackr Labs
      </Link>
      <div>
        <p className="text-sm font-medium text-muted-foreground">Stackr Labs</p>
        <h1 className="text-2xl font-bold">Lightning receipts</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Review payment amounts, fees and outcomes without connecting a wallet. Receipt files stay
          in this tab and are cleared on refresh. Do not include keys, credentials or other secrets.
        </p>
      </div>
      <LightningReceiptView />
    </main>
  );
}
