'use client';

import { CandleChart, DepthChart } from '@/components/tour/tour-charts';
import {
  Change,
  FeedTag,
  OUTLINE_CLASS,
  PageHead,
  Panel,
  Segmented,
} from '@/components/tour/tour-ui';
import { formatEuroCents, formatEuroPrice, type TourFeedStatus } from '@/lib/tour/tour-model';
import { tourStateAtom } from '@/lib/tour/tour-store';
import { useTourCandles, useTourView } from '@/lib/tour/use-tour-market';
import { useAtom } from 'jotai';
import Image from 'next/image';
import Link from 'next/link';

function candleNote(status: TourFeedStatus): string {
  if (status === 'live')
    return 'BTC/EUR over the last 24 hours, 30-minute candles from CoinGecko prices.';
  if (status === 'failed')
    return 'Sample candles around the current price. Price history did not load.';
  return 'Sample candles around the current price until price history loads.';
}

function bookNote(status: TourFeedStatus): string {
  if (status === 'live') return 'Live Kraken BTC/EUR order book, best ten levels each side.';
  if (status === 'failed')
    return 'Sample order book around the current price. The live book did not connect.';
  return 'Sample order book around the current price until the live book connects.';
}

export default function TourMarketsPage() {
  const [state, dispatch] = useAtom(tourStateAtom);
  const view = useTourView({ book: true });
  const { prices, book } = view;
  const { candles, status: candleStatus } = useTourCandles(prices.btcMicroEur);
  const chartStatus = state.marketMode === 'candles' ? candleStatus : view.bookStatus;

  return (
    <>
      <PageHead eyebrow="Markets / BTC-EUR" title="Markets">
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
              {formatEuroPrice(prices.btcMicroEur)}
            </span>
            <Change percent={prices.btcChangePercent} />
            <FeedTag status={view.priceStatus} subject="price" />
          </div>
          {state.marketMode === 'candles' ? (
            <CandleChart candles={candles} live={candleStatus === 'live'} />
          ) : (
            <DepthChart book={book} />
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2 font-mono text-xs text-muted-foreground">
            <FeedTag
              status={chartStatus}
              subject={state.marketMode === 'candles' ? 'candles' : 'book'}
            />
            <p data-testid="tour-chart-note">
              {state.marketMode === 'candles'
                ? candleNote(candleStatus)
                : bookNote(view.bookStatus)}
            </p>
          </div>
        </Panel>
        <div className="flex min-w-0 flex-col gap-5">
          <Panel label="Order book">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold">Top of book</h2>
              <FeedTag status={view.bookStatus} subject="book" />
            </div>
            <dl className="flex flex-col gap-3 font-mono text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Best bid</dt>
                <dd className="afterlight-amount text-success">
                  {formatEuroCents(book.bestBidCents)}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Best ask</dt>
                <dd className="afterlight-amount text-destructive">
                  {formatEuroCents(book.bestAskCents)}
                </dd>
              </div>
              <div className="flex justify-between gap-3 border-t border-border pt-3">
                <dt className="text-muted-foreground">Spread</dt>
                <dd className="afterlight-amount">
                  {formatEuroCents(book.bestAskCents - book.bestBidCents)}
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
