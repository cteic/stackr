'use client';

import {
  isThinOrderBook,
  Orderbook,
  SyntheticDataBadge,
  ThinOrderBookNote,
} from '@/components/orderbook';
import { formatAxisTime, getMarketChangeClass, getMarketChartColumnSpan } from '@/lib/chart-assets';
import type { DataPoint, PriceStudies, PriceStudySelection } from '@stackr/charts/core';
import { DepthChart, PriceChart } from '@stackr/charts/react';
import type { Currency, OrderBook } from '@stackr/models';
import { formatChange, formatFiat } from '@stackr/services';
import { Button, Callout, Card, Skeleton } from '@stackr/ui';
import type { ReactNode } from 'react';

interface ChartBodyProps {
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  onUseSynthetic?: () => void;
  points: DataPoint[];
  studies: PriceStudies;
  currency: Currency;
  rangeDays: number;
}

function ChartBody({
  isLoading,
  isError,
  onRetry,
  onUseSynthetic,
  points,
  studies,
  currency,
  rangeDays,
}: ChartBodyProps) {
  if (isLoading) {
    return <Skeleton width="100%" height={360} />;
  }
  if (isError) {
    return (
      <div className="flex h-[360px] flex-col items-center justify-center gap-3 px-4">
        <Callout variant="error" className="w-full">
          Couldn&apos;t load price history — the data source failed to respond.
        </Callout>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={onRetry}>
            Retry
          </Button>
          {onUseSynthetic && (
            <Button variant="primary" size="sm" onClick={onUseSynthetic}>
              Use synthetic feed
            </Button>
          )}
        </div>
      </div>
    );
  }
  if (points.length < 2) {
    return (
      <div className="flex h-[360px] items-center justify-center px-4 text-center text-sm text-muted-foreground">
        Not enough price history for this range. Try a longer range.
      </div>
    );
  }
  return (
    <PriceChart
      data={points}
      studies={studies}
      height={360}
      formatValue={(value) => formatFiat(value, currency)}
      formatTime={(ms) => formatAxisTime(ms, rangeDays)}
    />
  );
}

interface StudyControlsProps {
  selection: PriceStudySelection;
  studies: PriceStudies;
  showHistoryHint: boolean;
  onToggle: (study: keyof PriceStudySelection) => void;
  /** Drawn at the end of the indicator row, such as the synthetic data badge. */
  trailing?: ReactNode;
}

const STUDIES: { key: keyof PriceStudySelection; label: string }[] = [
  { key: 'bollinger', label: 'Bollinger Bands' },
  { key: 'ema', label: 'EMA 20' },
  { key: 'rsi', label: 'RSI 14' },
];

function StudyControls({
  selection,
  studies,
  showHistoryHint,
  onToggle,
  trailing,
}: StudyControlsProps) {
  const needsHistory =
    showHistoryHint && STUDIES.some(({ key }) => selection[key] && (studies[key]?.length ?? 0) < 2);
  return (
    <div className="mb-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="Chart indicators" className="flex flex-wrap gap-2">
          {STUDIES.map(({ key, label }) => (
            <Button
              key={key}
              type="button"
              size="sm"
              variant={selection[key] ? 'primary' : 'outline'}
              aria-pressed={selection[key]}
              onClick={() => onToggle(key)}
            >
              {label}
            </Button>
          ))}
        </div>
        {trailing}
      </div>
      {needsHistory && (
        <p role="status" className="text-xs text-muted-foreground">
          Some indicators need more price history. Try a longer range.
        </p>
      )}
    </div>
  );
}

interface MarketChartGridProps {
  chart: ChartBodyProps;
  selection: PriceStudySelection;
  onToggle: (study: keyof PriceStudySelection) => void;
  isCrypto: boolean;
  assetLabel?: string;
  quoteCurrency: Currency;
  pair: string;
  last?: number;
  changePct?: number;
  orderbook: OrderBook | null;
  /** The price line is generated, not fetched. */
  syntheticChart?: boolean;
  /** The order book and depth chart are generated, not live. */
  syntheticBook?: boolean;
  /** The asset has no known live feed, so no order book is drawn. */
  noLiveFeed?: boolean;
  /** Buttons that pick the chart view, drawn above the chart. */
  viewSwitch?: ReactNode;
  /** A chart to draw in place of the price line and its indicator controls. */
  alternateChart?: ReactNode;
}

export function MarketChartGrid({
  chart,
  selection,
  onToggle,
  isCrypto,
  assetLabel,
  quoteCurrency,
  pair,
  last,
  changePct,
  orderbook,
  syntheticChart = false,
  syntheticBook = false,
  noLiveFeed = false,
  viewSwitch,
  alternateChart,
}: MarketChartGridProps) {
  // The badge sits below the header so it never pushes the price onto a
  // second header row.
  const syntheticChartBadge = syntheticChart ? <SyntheticDataBadge /> : undefined;
  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
      <div
        className={`flex min-w-0 flex-col gap-4 ${getMarketChartColumnSpan(isCrypto || noLiveFeed)}`}
      >
        <Card className="p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="text-sm font-semibold">{assetLabel ?? '—'}</div>
              {viewSwitch}
            </div>
            {last !== undefined && (
              <div className="flex items-baseline gap-2">
                <span className="font-mono text-lg font-semibold">
                  {formatFiat(last, quoteCurrency)}
                </span>
                {changePct !== undefined && (
                  <span className={`font-mono text-xs ${getMarketChangeClass(changePct)}`}>
                    {formatChange(changePct)}
                  </span>
                )}
              </div>
            )}
          </div>

          {alternateChart ? (
            <>
              {syntheticChartBadge && <div className="mb-3">{syntheticChartBadge}</div>}
              {alternateChart}
            </>
          ) : (
            <div data-testid="price-chart" className="w-full">
              <StudyControls
                selection={selection}
                studies={chart.studies}
                onToggle={onToggle}
                showHistoryHint={!chart.isLoading && !chart.isError}
                trailing={syntheticChartBadge}
              />
              <ChartBody {...chart} />
            </div>
          )}
        </Card>

        {isCrypto && (
          <Card className="p-4" role="region" aria-labelledby="depth-chart-title">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 id="depth-chart-title" className="text-sm font-semibold">
                Depth Chart — {assetLabel}
              </h2>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">Prices in USD</span>
                {syntheticBook && <SyntheticDataBadge />}
              </div>
            </div>
            {orderbook && !syntheticBook && isThinOrderBook(orderbook) && (
              <div className="mb-2">
                <ThinOrderBookNote />
              </div>
            )}
            {orderbook ? (
              <DepthChart
                key={pair}
                bids={orderbook.bids}
                asks={orderbook.asks}
                dimensions={{ height: 260 }}
              />
            ) : (
              <Skeleton width="100%" height={260} />
            )}
          </Card>
        )}
      </div>

      {isCrypto && (
        <div className="min-w-0">
          {orderbook ? (
            <Orderbook orderbook={orderbook} synthetic={syntheticBook} />
          ) : (
            <Card className="p-4">
              <div className="mb-3 text-sm font-semibold">Order Book — {pair}</div>
              <Skeleton width="100%" height={340} />
            </Card>
          )}
        </div>
      )}

      {!isCrypto && noLiveFeed && (
        <Card className="min-w-0 p-4">
          <p className="text-sm text-muted-foreground">No live feed for this asset</p>
        </Card>
      )}
    </div>
  );
}
