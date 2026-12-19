import { Header } from '@/components/header';
import type { Metadata } from 'next';
import Link from 'next/link';

import { ExplainLoader } from './explain-loader';

export const metadata: Metadata = {
  title: 'Explain | Stackr Labs',
  description: 'Decode a Lightning invoice or a raw Bitcoin transaction in your browser.',
};

export default function ExplainPage() {
  return (
    <>
      <Header />
      <main className="page-shell flex flex-col gap-5">
        <Link href="/labs" className="w-fit rounded-sm text-sm text-muted-foreground underline">
          &larr; Back to Stackr Labs
        </Link>
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-primary">
            Stackr Labs · Bitcoin
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">Explain</h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Paste a Lightning invoice or a raw Bitcoin transaction and read what it is in one plain
            sentence. Read-only: Stackr decodes it on this device and never signs or sends anything.
            Outputs that pay, or imitate, one of your Bitcoin wallets are marked.
          </p>
        </div>
        <ExplainLoader />
      </main>
    </>
  );
}
