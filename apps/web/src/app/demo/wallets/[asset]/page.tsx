'use client';

import { OUTLINE_CLASS, PageHead, Panel } from '@/components/tour/tour-ui';
import { tourViewAtom } from '@/lib/tour/tour-store';
import { useAtomValue } from 'jotai';
import { ChevronLeft } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';

const SAMPLE_ADDRESS = { btc: 'Sample Bitcoin address', stx: 'Sample Stacks address' } as const;

export default function TourWalletPage() {
  const params = useParams<{ asset: string }>();
  const view = useAtomValue(tourViewAtom);
  const holding = view.holdings.find((entry) => entry.asset === params.asset);

  if (!holding) {
    return (
      <Panel label="Wallet not found">
        <h1 className="text-xl font-bold">That sample wallet does not exist</h1>
        <Link href="/demo/wallets" className={`${OUTLINE_CLASS} mt-4`}>
          Back to wallets
        </Link>
      </Panel>
    );
  }

  const events = view.allActivity.filter((row) => row.asset === holding.asset);

  return (
    <>
      <Link
        href="/demo/wallets"
        className="afterlight-control mb-4 inline-flex min-h-11 items-center gap-1 text-sm font-bold text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft aria-hidden className="h-4 w-4" /> Wallets
      </Link>
      <PageHead eyebrow="Wallet / Watch only" title={`${holding.name} wallet`} />
      <Panel accent label="Balance">
        <p className="font-mono text-sm uppercase tracking-wide text-muted-foreground">Balance</p>
        <p className="afterlight-amount mt-2 text-3xl sm:text-4xl">{holding.amount}</p>
        <p className="afterlight-amount mt-1 text-muted-foreground">{holding.fiat}</p>
        <dl className="mt-6 grid gap-4 border-t border-border pt-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="font-mono text-xs uppercase tracking-wide text-muted-foreground">
              Address
            </dt>
            <dd className="mt-1 break-words">{SAMPLE_ADDRESS[holding.asset]} (placeholder)</dd>
          </div>
          <div>
            <dt className="font-mono text-xs uppercase tracking-wide text-muted-foreground">
              Access
            </dt>
            <dd className="mt-1">Watch only. No key, no signing.</dd>
          </div>
        </dl>
      </Panel>
      <Panel className="mt-5" label="Wallet activity">
        <h2 className="mb-3 text-xl font-bold">Activity</h2>
        <ul className="divide-y divide-border border-y border-border">
          {events.map((row) => (
            <li key={row.id} className="flex items-center justify-between gap-4 py-4">
              <span>
                <span className="block font-bold">
                  {row.title}
                  {row.simulated && (
                    <span className="ml-2 font-mono text-xs text-warning">Simulated</span>
                  )}
                </span>
                <span className="block font-mono text-sm text-muted-foreground">{row.when}</span>
              </span>
              <span className="text-right">
                <span className="afterlight-amount block">{row.amount}</span>
                <span className="afterlight-amount block text-sm text-muted-foreground">
                  {row.fiat}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}
