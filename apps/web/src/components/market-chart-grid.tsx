'use client';

import {
  isThinOrderBook,
  Orderbook,
  SyntheticDataBadge,
  ThinOrderBookNote,
} from '@/components/orderbook';
import { formatAxisTime, getMarketChartColumnSpan } from '@/lib/chart-assets';
import { useElementHeight } from '@/lib/use-element-height';
import type { DataPoint, PriceStudies, PriceStudySelection } from '@stackr/charts/core';
import { DepthChart, PriceChart, RSI_PANE_HEIGHT } from '@stackr/charts/react';
import type { Currency, OrderBook } from '@stackr/models';
import { formatFiat } from '@stackr/services';
import { Button, Callout, Card, Skeleton } from '@stackr/ui';
import { useState, type ReactNode } from 'react';

/** Chart heights on a phone or tablet, where the page scrolls. */
const CHART_HEIGHT = 360;
const DEPTH_HEIGHT = 260;
/** The price plot never shrinks below this in a short desktop window. */
const MIN_CHART_HEIGHT = 160;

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

interface SizedChartBodyProps extends ChartBodyProps {
  height: number;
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
  height,
}: SizedChartBodyProps) {
  if (isLoading) {
    return <Skeleton width="100%" height="100%" />;
  }
  if (isError) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-4">
        <Callout variant="error" className="w-full">
          Couldn&apos;t load price history. The data source failed to respond.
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
      <div className="flex h-full items-center justify-center px-4 text-center text-sm text-muted-foreground">
        Not enough price history for this range. Try a longer range.
      </div>
    );
  }
  return (
    <PriceChart
      data={points}
      studies={studies}
      height={height}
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
    <div className="mb-3 space-y-2 xl:mb-2">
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

/**
 * Holds the price chart. On a wide screen the slot grows with the window and
 * the chart is drawn to its measured height; elsewhere it is a fixed height.
 */
function ChartSlot(props: ChartBodyProps) {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const measured = useElementHeight(slot);
  const rsiHeight = (props.studies.rsi?.length ?? 0) >= 2 ? RSI_PANE_HEIGHT : 0;
  const height =
    measured === undefined ? CHART_HEIGHT : Math.max(MIN_CHART_HEIGHT, measured - rsiHeight);
  return (
    <div
      ref={setSlot}
      className="relative xl:h-auto! xl:min-h-0 xl:flex-1"
      style={{ height: CHART_HEIGHT + rsiHeight }}
    >
      <div className="absolute inset-0">
        <ChartBody {...props} height={height} />
      </div>
    </div>
  );
}

interface DepthSlotProps {
  orderbook: OrderBook | null;
  pair: string;
}

function DepthSlot({ orderbook, pair }: DepthSlotProps) {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const height = useElementHeight(slot) ?? DEPTH_HEIGHT;
  return (
    <div ref={setSlot} className="relative h-[260px] xl:h-auto xl:min-h-0 xl:flex-1">
      <div className="absolute inset-0">
        {orderbook ? (
          <DepthChart
            key={pair}
            bids={orderbook.bids}
            asks={orderbook.asks}
            dimensions={{ height }}
          />
        ) : (
          <Skeleton width="100%" height="100%" />
        )}
      </div>
    </div>
  );
}

interface MarketChartGridProps {
  chart: ChartBodyProps;
  selection: PriceStudySelection;
  onToggle: (study: keyof PriceStudySelection) => void;
  isCrypto: boolean;
  assetLabel?: string;
  pair: string;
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
  /** A list of assets to pick from, drawn as a left column on a wide screen. */
  marketList?: ReactNode;
}

/**
 * The trading view. Phones and tablets stack the panels and scroll the page.
 * From the xl breakpoint it fills the space it is given: assets on the left,
 * the chart and depth chart in the middle, the order book on the right, with
 * each panel scrolling on its own.
 */
export function MarketChartGrid({
  chart,
  selection,
  onToggle,
  isCrypto,
  assetLabel,
  pair,
  orderbook,
  syntheticChart = false,
  syntheticBook = false,
  noLiveFeed = false,
  viewSwitch,
  alternateChart,
  marketList,
}: MarketChartGridProps) {
  // The badge sits below the header so it never pushes the view switch onto
  // a second header row.
  const syntheticChartBadge = syntheticChart ? <SyntheticDataBadge /> : undefined;
  const hasSideColumn = isCrypto || noLiveFeed;
  const desktopColumns = hasSideColumn
    ? 'xl:grid-cols-[13rem_minmax(0,1fr)_18rem]'
    : 'xl:grid-cols-[13rem_minmax(0,1fr)]';
  return (
    <div
      data-testid="market-terminal"
      className={`grid grid-cols-1 items-start gap-4 lg:grid-cols-3 xl:min-h-0 xl:flex-[1_1_0px] xl:grid-rows-[minmax(0,1fr)] xl:items-stretch xl:gap-1.5 ${desktopColumns}`}
    >
      {marketList && <div className="hidden min-h-0 xl:flex xl:flex-col">{marketList}</div>}

      <div
        className={`flex min-w-0 flex-col gap-4 xl:col-span-1 xl:min-h-0 xl:gap-1.5 ${getMarketChartColumnSpan(hasSideColumn)}`}
      >
        <Card data-testid="chart-panel" className="flex flex-col p-4 xl:min-h-0 xl:flex-1 xl:p-3">
          <div className="mb-3 flex flex-wrap items-center gap-3 xl:mb-2">
            <div className="text-sm font-semibold">{assetLabel ?? '-'}</div>
            {viewSwitch}
          </div>

          {alternateChart ? (
            <div className="xl:min-h-0 xl:flex-1 xl:overflow-y-auto">
              {syntheticChartBadge && <div className="mb-3">{syntheticChartBadge}</div>}
              {alternateChart}
            </div>
          ) : (
            <div data-testid="price-chart" className="flex w-full flex-col xl:min-h-0 xl:flex-1">
              <StudyControls
                selection={selection}
                studies={chart.studies}
                onToggle={onToggle}
                showHistoryHint={!chart.isLoading && !chart.isError}
                trailing={syntheticChartBadge}
              />
              <ChartSlot {...chart} />
            </div>
          )}
        </Card>

        {isCrypto && (
          <Card
            className="flex flex-col p-4 xl:h-[28%] xl:min-h-44 xl:p-3"
            role="region"
            aria-labelledby="depth-chart-title"
          >
            <div className="mb-3 flex items-center justify-between gap-2 xl:mb-2">
              <h2 id="depth-chart-title" className="text-sm font-semibold">
                Depth Chart · {assetLabel}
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
            <DepthSlot orderbook={orderbook} pair={pair} />
          </Card>
        )}
      </div>

      {isCrypto && (
        <div className="min-w-0 xl:min-h-0">
          {orderbook ? (
            <Orderbook orderbook={orderbook} synthetic={syntheticBook} fill />
          ) : (
            <Card className="p-4 xl:h-full">
              <div className="mb-3 text-sm font-semibold">Order Book · {pair}</div>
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
