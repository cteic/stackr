import type { Metadata } from 'next';
import Link from 'next/link';

import { ExplainLoader } from './explain-loader';

export const metadata: Metadata = {
  title: 'Explain | Stackr Labs',
  description:
    'Decode a Lightning invoice or a raw Bitcoin transaction in your browser. Unlisted Stackr experiment.',
};

export default function ExplainPage() {
  return (
    <main className="mx-auto flex w-full max-w-4xl min-w-0 flex-col gap-5 px-4 py-6 md:px-5 md:py-7">
      <Link href="/labs" className="w-fit rounded-sm text-sm text-muted-foreground underline">
        Back to Stackr Labs
      </Link>
      <div>
        <p className="text-sm font-medium text-muted-foreground">Stackr Labs</p>
        <h1 className="text-2xl font-bold">Explain</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Paste a Lightning invoice or a raw Bitcoin transaction and read what it is in one plain
          sentence. Read-only: Stackr decodes it on this device and never signs or sends anything.
          Outputs that pay, or imitate, one of your Bitcoin wallets are marked.
        </p>
      </div>
      <ExplainLoader />
    </main>
  );
}
