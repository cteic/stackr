'use client';

import { toDataPoints } from '@/lib/chart-assets';
import { useBtcLongHistory, usePriceHistory } from '@stackr/queries';
import { Button, Callout, Skeleton } from '@stackr/ui';
import { useMemo, useState } from 'react';

import {
  BITCOIN_ERA_STARTS,
  PLANB_2019_MODEL,
  stockToFlow,
  type DataPoint,
} from '@cteic/charts/core';
import { SeriesChart, stockToFlowSeries, type ChartSeries } from '@cteic/charts/react';

const CHART_HEIGHT = 460;

const compactUsd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  maximumSignificantDigits: 3,
});
const year = new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone: 'UTC' });

function formatPrice(value: number): string {
  return compactUsd.format(value);
}

const day = new Intl.DateTimeFormat('en-GB', { month: 'short', day: 'numeric', timeZone: 'UTC' });
function formatDay(ms: number) {
  return day.format(ms);
}

function formatYear(ms: number): string {
  return year.format(ms);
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
  const series = stockToFlowSeries(prices, {
    model: PLANB_2019_MODEL,
    priceColor: 'var(--color-chain-btc)',
    modelColor: 'var(--color-foreground)',
  }).map((line) => ({ ...line, label: line.key === 'price' ? 'BTC' : 'S/F' }));
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Scroll price chart">
      <div className="min-w-[365px]">
        <SeriesChart
          series={[...series, ...overlays]}
          markers={BITCOIN_ERA_STARTS.slice(1).map((x) => ({ x, label: 'Halving' }))}
          scale="log"
          ariaLabel={[
            'Bitcoin price against the stock-to-flow model',
            ...overlays.map((line) => line.label),
          ].join(', ')}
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

const coins: Coin[] = ['stx', 'eth', 'sol'];
type Coin = 'stx' | 'eth' | 'sol';
const colors: Record<Coin, string> = {
  stx: 'var(--color-chain-stx)',
  eth: 'var(--color-chain-eth)',
  sol: 'var(--color-success)',
};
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
  const full = useMemo(
    () => toDataPoints(query.data ?? []).filter((point) => point.y > 0),
    [query.data]
  );
  const last = full.at(-1);
  const end = last?.x ?? 0;
  const start = days === 0 ? 0 : end - days * 86400000;
  const prices = full.filter((point) => point.x >= start);
  const ratio = last ? stockToFlow(last.x).ratio : null;
  const overlays: ChartSeries[] = [];
  const missing: Coin[] = [];
  for (const coin of selected) {
    const feed = feeds[coin];
    const data = toDataPoints(feed.data ?? []).filter(
      (point) => point.x >= start && point.x <= end && point.y > 0
    );
    if (data.length >= 2)
      overlays.push({ key: coin, label: coin.toUpperCase(), data, color: colors[coin] });
    else if (!feed.isLoading) missing.push(coin);
  }
  function toggle(coin: Coin) {
    if (!selected.includes(coin) && days === 0) setDays(365);
    setSelected((current) =>
      current.includes(coin) ? current.filter((item) => item !== coin) : [...current, coin]
    );
  }
  return (
    <section aria-label="Bitcoin supply and market prices">
      {last && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4 border-b pb-5">
          <div>
            <p className="text-xs text-muted-foreground">
              BTC / USD · {formatDay(end)} {formatYear(end)}
            </p>
            <div className="mt-1 text-2xl font-semibold tabular-nums sm:text-3xl">
              {usd.format(last.y)}
            </div>
          </div>
          <div className="border-l-2 border-chain-btc pl-4">
            <p className="text-xs text-muted-foreground">Stock / annual issuance</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{ratio?.toFixed(1) ?? '—'}×</p>
          </div>
        </div>
      )}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Compare USD prices"
          className="flex flex-wrap items-center gap-2"
        >
          <span className="text-xs text-muted-foreground">Compare</span>
          {coins.map((coin) => (
            <Button
              key={coin}
              size="sm"
              variant="outline"
              aria-pressed={selected.includes(coin)}
              onClick={() => toggle(coin)}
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
        <div role="group" aria-label="Time range" className="flex gap-1">
          {ranges.map((range) => (
            <Button
              key={range.label}
              size="sm"
              variant={days === range.days ? 'primary' : 'ghost'}
              aria-pressed={days === range.days}
              onClick={() => {
                setDays(range.days);
                if (range.days === 0) setSelected([]);
              }}
            >
              {range.label}
            </Button>
          ))}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        USD · Log scale · Comparisons cover the last year. All shows Bitcoin’s full history.
      </p>
      <div role="status" className="text-xs text-muted-foreground">
        {selected.some((coin) => feeds[coin].isLoading) && (
          <p className="mt-2">Loading comparison prices…</p>
        )}
        {missing.map((coin) => (
          <p key={coin} className="mt-2">
            {coin.toUpperCase()} history unavailable.{' '}
            <button
              className="underline"
              onClick={() => {
                void feeds[coin].refetch();
              }}
            >
              Retry {coin.toUpperCase()}
            </button>
          </p>
        ))}
      </div>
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
