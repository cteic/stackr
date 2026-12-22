'use client';

import { HoldingRows } from '@/components/tour/holding-rows';
import { AllocationRing, ValueChart } from '@/components/tour/tour-charts';
import { CutButton, FeedTag, PageHead, Panel, Segmented } from '@/components/tour/tour-ui';
import { TOUR_PERIOD_LABELS, TOUR_PERIODS, type TourFeedStatus } from '@/lib/tour/tour-model';
import { tourStateAtom } from '@/lib/tour/tour-store';
import { useTourView } from '@/lib/tour/use-tour-market';
import { useAtom } from 'jotai';
import { ChevronRight } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';

/** What the chart footnote says about the figures above it. */
function valueNote(priceStatus: TourFeedStatus, historyStatus: TourFeedStatus): string {
  if (priceStatus === 'pending') return 'Sample balances at sample prices until live prices load.';
  if (priceStatus === 'failed') {
    return 'Sample balances at sample prices. The live price lookup did not answer.';
  }
  if (historyStatus === 'live') {
    return 'Sample balances at live EUR prices. The chart replays real prices over the range.';
  }
  if (historyStatus === 'failed') {
    return 'Sample balances at live EUR prices. The chart is a sample shape: price history did not load.';
  }
  return 'Sample balances at live EUR prices. The chart is a sample shape until price history loads.';
}

export default function TourPortfolioPage() {
  const [state, dispatch] = useAtom(tourStateAtom);
  const view = useTourView({ history: true });
  const btc = view.holdings[0];

  return (
    <>
      <PageHead eyebrow="Overview / Watch only" title="Portfolio">
        <Segmented
          label="Bitcoin unit"
          value={state.unit}
          onChange={(unit) => dispatch({ type: 'unit/set', unit })}
          options={[
            { value: 'btc', label: 'BTC' },
            { value: 'sats', label: 'sats' },
          ]}
        />
      </PageHead>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <Panel accent label="Total value">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="font-mono text-sm uppercase tracking-wide text-muted-foreground">
                Total value · EUR
              </p>
              <p
                className="afterlight-amount mt-2 text-4xl sm:text-5xl"
                data-testid="tour-total"
                aria-live="polite"
              >
                {view.total}
              </p>
              <p
                className={`afterlight-amount mt-2 text-sm ${view.masked || view.marketUp ? 'text-success' : 'text-destructive'}`}
              >
                {view.marketChange}
              </p>
              {view.depositNote !== '' && (
                <p
                  className="afterlight-amount mt-1 text-sm text-warning"
                  data-testid="tour-deposit-note"
                >
                  {view.depositNote}
                </p>
              )}
            </div>
            <Segmented
              label="Range"
              value={state.period}
              onChange={(period) => dispatch({ type: 'period/set', period })}
              options={TOUR_PERIODS.map((period) => ({
                value: period,
                label: TOUR_PERIOD_LABELS[period],
              }))}
            />
          </div>
          <div className="mt-4">
            <ValueChart series={view.seriesCents} summary={view.chartSummary} />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-xs text-muted-foreground">
            <FeedTag status={view.priceStatus} subject="prices" />
            <p data-testid="tour-value-note">{valueNote(view.priceStatus, view.historyStatus)}</p>
          </div>
        </Panel>

        <Link
          href="/demo/agent"
          className="afterlight-control flex min-w-0 items-stretch bg-popover transition-colors duration-150 hover:bg-secondary xl:flex-col"
        >
          <Image
            unoptimized
            src="/afterlight/agent.webp"
            alt=""
            width={680}
            height={652}
            loading="lazy"
            className="w-28 shrink-0 object-cover object-top sm:w-40 xl:aspect-[3/2] xl:w-full"
          />
          <span className="flex flex-1 items-center justify-between gap-3 p-5">
            <span>
              <span className="block font-mono text-[13px] uppercase tracking-wide text-success">
                Agent / Read only
              </span>
              <span className="mt-1 block text-lg font-bold">What&apos;s in my stack?</span>
            </span>
            <ChevronRight aria-hidden className="h-5 w-5 shrink-0" />
          </span>
        </Link>

        <Panel label="Holdings">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-xl font-bold">Holdings</h2>
            <Link
              href="/demo/activity"
              className="afterlight-control inline-flex min-h-11 items-center gap-1 text-sm font-bold text-success"
            >
              View activity <ChevronRight aria-hidden className="h-4 w-4" />
            </Link>
          </div>
          <HoldingRows holdings={view.holdings} />
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <CutButton
              className="w-full sm:w-auto"
              onClick={() =>
                dispatch({ type: state.receipt ? 'receipt/undo' : 'receipt/simulate' })
              }
            >
              {view.receiptLabel}
            </CutButton>
            <span className="font-mono text-sm text-muted-foreground">Sample portfolio</span>
          </div>
        </Panel>

        <Panel label="Allocation">
          <h2 className="mb-4 border-b border-border pb-4 text-xl font-bold">Allocation</h2>
          <AllocationRing shareBps={btc?.shareBps ?? 0} label="BTC" />
          <ul className="mt-4 flex flex-col gap-3 font-mono text-sm">
            {view.holdings.map((holding) => (
              <li key={holding.asset} className="flex items-center gap-3">
                <span
                  aria-hidden
                  className={`h-2.5 w-2.5 ${holding.asset === 'btc' ? 'bg-chain-btc' : 'bg-chain-stx'}`}
                />
                {holding.ticker}
                <span className="afterlight-amount ml-auto">
                  {(holding.shareBps / 100).toFixed(1)}%
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 font-mono text-xs text-muted-foreground">
            Shares are proportions of the sample, shown even when amounts are hidden.
          </p>
        </Panel>
      </div>
    </>
  );
}
