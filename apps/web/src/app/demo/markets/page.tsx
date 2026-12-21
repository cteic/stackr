'use client';

import { CandleChart, DepthChart } from '@/components/tour/tour-charts';
import { Change, OUTLINE_CLASS, PageHead, Panel, Segmented } from '@/components/tour/tour-ui';
import { formatEuroCents, TOUR_FIXTURE, tourCandles, tourDepth } from '@/lib/tour/tour-model';
import { tourStateAtom } from '@/lib/tour/tour-store';
import { useAtom } from 'jotai';
import Image from 'next/image';
import Link from 'next/link';

export default function TourMarketsPage() {
  const [state, dispatch] = useAtom(tourStateAtom);
  const depth = tourDepth();

  return (
    <>
      <PageHead eyebrow="Markets / Sample BTC-EUR" title="Markets">
        <Segmented
          label="Chart type"
          value={state.marketMode}
          onChange={(mode) => dispatch({ type: 'market/set', mode })}
          options={[
            { value: 'candles', label: 'Candles' },
            { value: 'depth', label: 'Depth' },
          ]}
        />
      </PageHead>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,18rem)]">
        <Panel accent label="BTC/EUR chart">
          <div className="mb-4 flex flex-wrap items-baseline gap-4">
            <h2 className="font-mono text-sm uppercase tracking-wide text-muted-foreground">
              BTC / EUR
            </h2>
            <span className="afterlight-amount text-3xl">
              {formatEuroCents(TOUR_FIXTURE.btcPriceCents)}
            </span>
            <Change percent={TOUR_FIXTURE.btcChangePercent} />
          </div>
          {state.marketMode === 'candles' ? (
            <CandleChart candles={tourCandles('day')} />
          ) : (
            <DepthChart bids={depth.bids} asks={depth.asks} />
          )}
          <p className="mt-3 font-mono text-xs text-muted-foreground">
            {state.marketMode === 'candles'
              ? 'Illustrative 30-minute candles from sample closes. Not a live feed.'
              : 'Sample order book. Not a live book.'}
          </p>
        </Panel>
        <div className="flex min-w-0 flex-col gap-5">
          <Panel label="Sample book">
            <h2 className="mb-3 text-lg font-bold">Top of book</h2>
            <dl className="flex flex-col gap-3 font-mono text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Best bid</dt>
                <dd className="afterlight-amount text-success">
                  {formatEuroCents(TOUR_FIXTURE.bestBidCents)}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Best ask</dt>
                <dd className="afterlight-amount text-destructive">
                  {formatEuroCents(TOUR_FIXTURE.bestAskCents)}
                </dd>
              </div>
              <div className="flex justify-between gap-3 border-t border-border pt-3">
                <dt className="text-muted-foreground">Spread</dt>
                <dd className="afterlight-amount">
                  {formatEuroCents(TOUR_FIXTURE.bestAskCents - TOUR_FIXTURE.bestBidCents)}
                </dd>
              </div>
            </dl>
          </Panel>
          <div className="flex min-w-0 items-center gap-4 border border-border bg-card p-4">
            <Image
              unoptimized
              src="/afterlight/bull.svg"
              alt=""
              width={320}
              height={234}
              loading="lazy"
              className="h-16 w-auto shrink-0"
            />
            <div className="min-w-0">
              <p className="text-sm font-bold">See the real market</p>
              <Link href="/market" className={`${OUTLINE_CLASS} mt-2 min-h-11 px-3`}>
                Open live markets
              </Link>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
