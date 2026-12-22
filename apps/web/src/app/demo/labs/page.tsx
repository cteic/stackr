'use client';

import { OUTLINE_CLASS, PageHead, Panel, Segmented } from '@/components/tour/tour-ui';
import type { TourLab } from '@/lib/tour/tour-model';
import { tourStateAtom } from '@/lib/tour/tour-store';
import { useAtom } from 'jotai';
import Link from 'next/link';

interface LabSample {
  title: string;
  intro: string;
  rows: readonly (readonly [string, string])[];
  href: string;
  cta: string;
}

const SAMPLES: Record<TourLab, LabSample> = {
  invoice: {
    title: 'Sample Lightning invoice',
    intro:
      'What a decoded invoice looks like. Every field is untrusted text from the invoice itself.',
    rows: [
      ['Amount', '21 sats'],
      ['Description', 'Sample report purchase'],
      ['Expires', '1 hour after creation'],
      ['Network', 'Bitcoin mainnet'],
    ],
    href: '/labs/explain',
    cta: 'Open the real decoder',
  },
  transaction: {
    title: 'Sample Bitcoin transaction',
    intro: 'What a decoded raw transaction looks like: inputs, outputs and the fee between them.',
    rows: [
      ['Inputs', '1'],
      ['Outputs', '2'],
      ['Fee', '1 sat per vbyte (sample)'],
      ['Status', 'Decoded locally, not broadcast'],
    ],
    href: '/labs/explain',
    cta: 'Open the real decoder',
  },
  receipt: {
    title: 'Two sample receipts',
    intro:
      'Both cost the same. One returned what was paid for. The other settled and returned nothing.',
    rows: [
      ['Receipt A', 'Payment 21 sats, fee 1 sat. Settled, result received'],
      ['Receipt B', 'Payment 21 sats, fee 1 sat. Paid, no result'],
      ['Failed?', 'No. "Paid, no result" is not a failed payment'],
      ['Portfolio', 'Receipts are never counted as a portfolio credit'],
    ],
    href: '/labs/lightning',
    cta: 'Open the receipt viewer',
  },
};

export default function TourLabsPage() {
  const [state, dispatch] = useAtom(tourStateAtom);
  const sample = SAMPLES[state.lab];

  return (
    <>
      <PageHead eyebrow="Labs / Samples" title="Labs">
        <Segmented
          label="Sample"
          value={state.lab}
          onChange={(lab) => dispatch({ type: 'lab/set', lab })}
          options={[
            { value: 'invoice', label: 'Invoice' },
            { value: 'transaction', label: 'Transaction' },
            { value: 'receipt', label: 'Receipt' },
          ]}
        />
      </PageHead>
      <Panel accent label={sample.title}>
        <h2 className="text-xl font-bold">{sample.title}</h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          {sample.intro}
        </p>
        <dl className="mt-5 divide-y divide-border border-y border-border">
          {sample.rows.map(([term, detail]) => (
            <div key={term} className="grid gap-1 py-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
              <dt className="font-mono text-xs uppercase tracking-wide text-muted-foreground">
                {term}
              </dt>
              <dd className="break-words text-sm">{detail}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 font-mono text-xs text-muted-foreground">
          A static sample. It is separate from the real tool, which works on what you paste, in your
          tab.
        </p>
        <Link href={sample.href} prefetch={false} className={`${OUTLINE_CLASS} mt-4`}>
          {sample.cta}
        </Link>
      </Panel>
    </>
  );
}
