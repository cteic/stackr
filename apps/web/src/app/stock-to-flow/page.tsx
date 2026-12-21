import { Header } from '@/components/header';
import { MarketStockToFlowView } from '@/components/market-stock-to-flow-view';
import { pageMetadata } from '@/lib/page-metadata';
import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = pageMetadata({
  title: 'Bitcoin Stock-to-Flow Chart | Stackr',
  description:
    'Bitcoin price on a log scale against its stock-to-flow ratio: supply divided by one year of new coins. Compare BTC with STX, ETH and SOL over the past year.',
  path: '/stock-to-flow',
});

export default function StockToFlowPage() {
  return (
    <>
      <Header />
      <main className="mx-auto w-full min-w-0 max-w-6xl px-4 py-6 md:px-5 md:py-7">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="mb-2 text-xs uppercase tracking-[0.18em] text-muted-foreground">
              Bitcoin / Issuance
            </p>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Stock-to-flow</h1>
          </div>
          <Link href="/labs/explain" className="text-sm text-primary hover:underline">
            Decode a transaction ↗
          </Link>
        </div>
        <div className="min-w-0 border bg-card p-3 sm:p-6">
          <MarketStockToFlowView />
        </div>
      </main>
    </>
  );
}
