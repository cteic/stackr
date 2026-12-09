'use client';

import { toDataPoints } from '@/lib/chart-assets';
import { useBtcLongHistory } from '@stackr/queries';
import { Button, Callout, Skeleton } from '@stackr/ui';
import { useMemo } from 'react';

import type { DataPoint } from '@cteic/charts/core';
import { StockToFlowChart } from '@cteic/charts/react';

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

function formatYear(ms: number): string {
  return year.format(ms);
}

interface StockToFlowBodyProps {
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  prices: DataPoint[];
}

export function StockToFlowBody({ isLoading, isError, onRetry, prices }: StockToFlowBodyProps) {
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
  return (
    <StockToFlowChart
      prices={prices}
      height={CHART_HEIGHT}
      formatValue={formatPrice}
      formatTime={formatYear}
    />
  );
}

/**
 * Bitcoin's full USD price history against the stock-to-flow model, on a log
 * axis. The note under the chart is part of the view: the model is a curve
 * fit and must not read as a forecast.
 */
type StockToFlowPanelProps = StockToFlowBodyProps;

export function StockToFlowPanel({ isLoading, isError, onRetry, prices }: StockToFlowPanelProps) {
  return (
    <div data-testid="stock-to-flow-chart" className="w-full">
      <StockToFlowBody {...{ isLoading, isError, onRetry, prices }} />
      <p role="note" className="mt-3 text-xs text-muted-foreground">
        Stock-to-flow is supply divided by one year of new coins. The dashed line is a curve fitted
        to past prices in 2019. It is not a forecast, and price has spent long periods far from it.
        Prices are in USD on a log scale.
      </p>
    </div>
  );
}

export function MarketStockToFlowView() {
  const query = useBtcLongHistory();
  const prices = useMemo(() => toDataPoints(query.data ?? []), [query.data]);

  return (
    <StockToFlowPanel
      isLoading={query.isLoading}
      isError={query.isError}
      onRetry={() => {
        void query.refetch();
      }}
      prices={prices}
    />
  );
}
