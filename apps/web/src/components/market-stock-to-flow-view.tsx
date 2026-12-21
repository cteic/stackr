'use client';

import { toDataPoints } from '@/lib/chart-assets';
import {
  bitcoinSeries,
  chartLabel,
  closeLagDays,
  coins,
  colors,
  comparisons,
  formatDay,
  formatYear,
  halvings,
  priceWindow,
  STALE_CLOSE_DAYS,
  type Coin,
} from '@/lib/price-window';
import { useBtcLongHistory, usePriceHistory } from '@stackr/queries';
import { Button, Callout, Skeleton } from '@stackr/ui';
import { useMemo, useState } from 'react';

import { stockToFlow, type DataPoint } from '@cteic/charts/core';
import { SeriesChart, type ChartSeries } from '@cteic/charts/react';

const CHART_HEIGHT = 460;

const compactUsd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  maximumSignificantDigits: 3,
});
function formatPrice(value: number): string {
  return compactUsd.format(value);
}

interface StockToFlowBodyProps {
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  prices: DataPoint[];
  overlays?: ChartSeries[];
  shortRange?: boolean;
}

export function StockToFlowBody({
  isLoading,
  isError,
  onRetry,
  prices,
  overlays = [],
  shortRange = false,
}: StockToFlowBodyProps) {
  if (isLoading) {
    return <Skeleton width="100%" height={CHART_HEIGHT} />;
  }
  if (isError) {
    return (
      <div className="flex h-[460px] flex-col items-center justify-center gap-3 px-4">
        <Callout variant="error" className="w-full">
          Couldn&apos;t load Bitcoin&apos;s price history. The data source failed to respond.
        </Callout>
        <Button variant="outline" size="sm" onClick={onRetry}>
          Retry
        </Button>
      </div>
    );
  }
  if (prices.length < 2) {
    return (
      <div className="flex h-[460px] items-center justify-center text-sm text-muted-foreground">
        No price history available.
      </div>
    );
  }
  const series = bitcoinSeries(prices);
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Scroll price chart">
      <div className="min-w-[365px]">
        <SeriesChart
          series={[...series, ...overlays]}
          markers={halvings}
          scale="log"
          ariaLabel={chartLabel(overlays)}
          height={CHART_HEIGHT}
          formatValue={formatPrice}
          formatTime={shortRange ? formatDay : formatYear}
        />
      </div>
    </div>
  );
}

/**
 * Bitcoin's full USD price history against the stock-to-flow model, on a log
 * axis. The note under the chart is part of the view: the model is a curve
 * fit and must not read as a forecast.
 */
type StockToFlowPanelProps = StockToFlowBodyProps;

export function StockToFlowPanel({
  isLoading,
  isError,
  onRetry,
  prices,
  overlays = [],
  shortRange = false,
}: StockToFlowPanelProps) {
  return (
    <div data-testid="stock-to-flow-chart" className="w-full min-w-0">
      <StockToFlowBody {...{ isLoading, isError, onRetry, prices, overlays, shortRange }} />
      <p role="note" className="mt-3 text-xs text-muted-foreground">
        Stock-to-flow is supply divided by one year of new coins. The dashed line is a curve fitted
        to past prices in 2019. It is not a forecast, and price has spent long periods far from it.
        Prices are in USD on a log scale.
      </p>
    </div>
  );
}

const ranges = [
  { days: 90, label: '90D' },
  { days: 365, label: '1Y' },
  { days: 0, label: 'All' },
];

export function MarketStockToFlowView() {
  const query = useBtcLongHistory();
  const [selected, setSelected] = useState<Coin[]>([]);
  const [days, setDays] = useState(0);
  const feeds = {
    stx: usePriceHistory('stx', 365, 'usd', { enabled: selected.includes('stx') }),
    eth: usePriceHistory('eth', 365, 'usd', { enabled: selected.includes('eth') }),
    sol: usePriceHistory('sol', 365, 'usd', { enabled: selected.includes('sol') }),
  };
  const window = useMemo(
    () => priceWindow(toDataPoints(query.data ?? []), days),
    [query.data, days]
  );
  const { last, prices } = window;
  const { overlays, missing } = comparisons(
    window,
    selected.map((coin) => ({
      coin,
      points: toDataPoints(feeds[coin].data ?? []),
      loading: feeds[coin].isLoading,
    }))
  );
  function toggle(coin: Coin) {
    if (!selected.includes(coin) && days === 0) setDays(365);
    setSelected((current) =>
      current.includes(coin) ? current.filter((item) => item !== coin) : [...current, coin]
    );
  }
  return (
    <section aria-label="Bitcoin supply and market prices">
      {last && <PriceSummary last={last} />}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <CoinButtons selected={selected} onToggle={toggle} />
        <RangeButtons
          days={days}
          onRange={(range) => {
            setDays(range);
            if (range === 0) setSelected([]);
          }}
        />
      </div>
      <ComparisonStatus
        first={prices[0]}
        last={last}
        missing={missing}
        loading={selected.some((coin) => feeds[coin].isLoading)}
        onRetry={(coin) => {
          void feeds[coin].refetch();
        }}
      />
      <StockToFlowPanel
        isLoading={query.isLoading}
        isError={query.isError && !last}
        onRetry={() => {
          void query.refetch();
        }}
        prices={prices}
        overlays={overlays}
        shortRange={days !== 0}
      />
    </section>
  );
}
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

interface PriceSummaryProps {
  last: DataPoint;
}
function PriceSummary({ last }: PriceSummaryProps) {
  const { ratio } = stockToFlow(last.x);
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-4 border-b pb-5">
      <div>
        <p className="text-xs text-muted-foreground">
          BTC / USD · Last close {formatDay(last.x)} {formatYear(last.x)}
        </p>
        <div className="mt-1 text-2xl font-semibold tabular-nums sm:text-3xl">
          {usd.format(last.y)}
        </div>
        {closeLagDays(last.x) >= STALE_CLOSE_DAYS && (
          <p className="mt-1 text-xs text-warning">
            The daily price source has no close after this date yet.
          </p>
        )}
      </div>
      <div className="border-l-2 border-chain-btc pl-4">
        <p className="text-xs text-muted-foreground">Stock / annual issuance</p>
        <p className="mt-1 text-2xl font-semibold tabular-nums">
          {ratio === null ? 'Not available' : `${ratio.toFixed(1)}×`}
        </p>
      </div>
    </div>
  );
}

interface CoinButtonsProps {
  selected: Coin[];
  onToggle: (coin: Coin) => void;
}
function CoinButtons({ selected, onToggle }: CoinButtonsProps) {
  return (
    <div role="group" aria-label="Compare USD prices" className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-muted-foreground">Compare</span>
      {coins.map((coin) => (
        <Button
          key={coin}
          size="sm"
          variant="outline"
          aria-pressed={selected.includes(coin)}
          onClick={() => onToggle(coin)}
          className="gap-2 aria-pressed:border-foreground aria-pressed:bg-muted"
        >
          <span
            aria-hidden
            className="size-2 rounded-full"
            style={{ backgroundColor: colors[coin] }}
          />
          {coin.toUpperCase()}
          {selected.includes(coin) && <span aria-hidden>✓</span>}
        </Button>
      ))}
    </div>
  );
}

interface RangeButtonsProps {
  days: number;
  onRange: (days: number) => void;
}
function RangeButtons({ days, onRange }: RangeButtonsProps) {
  return (
    <div role="group" aria-label="Time range" className="flex gap-1">
      {ranges.map((range) => (
        <Button
          key={range.label}
          size="sm"
          variant={days === range.days ? 'primary' : 'ghost'}
          aria-pressed={days === range.days}
          onClick={() => onRange(range.days)}
        >
          {range.label}
        </Button>
      ))}
    </div>
  );
}

interface ComparisonStatusProps {
  last: DataPoint | undefined;
  first: DataPoint | undefined;
  missing: Coin[];
  loading: boolean;
  onRetry: (coin: Coin) => void;
}
function ComparisonStatus({ last, first, missing, loading, onRetry }: ComparisonStatusProps) {
  return (
    <>
      <p className="text-xs text-muted-foreground">
        {first && last && first.x < last.x && (
          <span>
            {formatDay(first.x)} {formatYear(first.x)} – {formatDay(last.x)} {formatYear(last.x)}{' '}
            ·{' '}
          </span>
        )}
        USD · Log scale · Comparisons cover the last year. All shows Bitcoin’s full history.
      </p>
      <div role="status" className="text-xs text-muted-foreground">
        {loading && <p className="mt-2">Loading comparison prices…</p>}
        {missing.map((coin) => (
          <p key={coin} className="mt-2">
            {coin.toUpperCase()} history unavailable.{' '}
            <button className="underline" onClick={() => onRetry(coin)}>
              Retry {coin.toUpperCase()}
            </button>
          </p>
        ))}
      </div>
    </>
  );
}
