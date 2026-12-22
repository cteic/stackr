'use client';

import { btcCloses, type TourHolding } from '@/lib/tour/tour-model';
import { useTourHistory } from '@/lib/tour/use-tour-market';
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';

import { Sparkline } from './tour-charts';
import { Change, Coin, FeedTag } from './tour-ui';

const STX_SHAPE = [122, 121, 122.3, 121, 121, 119, 118, 120, 119, 120.5, 120];

export function HoldingRows({ holdings }: { holdings: readonly TourHolding[] }) {
  // The sparklines draw the last day of real prices once they load.
  const { history, status } = useTourHistory('day', true);
  const shape = {
    btc: history?.btcMicroEur ?? btcCloses('day'),
    stx: history?.stxMicroEur ?? STX_SHAPE,
  };
  return (
    <>
      <p className="mb-2 hidden items-center gap-2 font-mono text-xs text-muted-foreground md:flex">
        <FeedTag status={status} subject="24h lines" />
        {status === 'live' ? 'Real prices over the last day.' : 'Sample shapes, not real prices.'}
      </p>
      <ul className="divide-y divide-border border-y border-border">
        {holdings.map((holding) => (
          <li key={holding.asset}>
            <Link
              href={`/demo/wallets/${holding.asset}`}
              className="afterlight-control flex min-h-[88px] items-center gap-4 py-4 transition-colors duration-150 hover:bg-secondary/60"
            >
              <Coin asset={holding.asset} />
              <span className="min-w-0">
                <span className="block text-base font-bold sm:text-lg">{holding.name}</span>
                <span className="block font-mono text-sm text-muted-foreground">
                  {holding.ticker}
                </span>
              </span>
              <span className="ml-4 hidden items-center gap-4 md:flex">
                <Sparkline series={shape[holding.asset]} up={(holding.changePercent ?? 0) >= 0} />
                <Change percent={holding.changePercent} />
              </span>
              <span className="ml-auto min-w-0 text-right">
                <span className="afterlight-amount block text-sm sm:text-base">
                  {holding.amount}
                </span>
                <span className="afterlight-amount block text-sm text-muted-foreground">
                  {holding.fiat}
                </span>
              </span>
              <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="sr-only">View {holding.name} wallet</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
