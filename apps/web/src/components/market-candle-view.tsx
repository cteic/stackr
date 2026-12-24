'use client';

import { CandleIntervalControls } from '@/components/candle-interval-controls';
import {
  candleChartTitle,
  formatCandleAxisTime,
  formatCrosshairTime,
  hasEnoughCandleHistory,
  tokenizedCandleChartTitle,
  VISIBLE_CANDLES,
} from '@/lib/chart-views';
import { useElementHeight } from '@/lib/use-element-height';
import type { Candle, CandleInterval, Chain } from '@stackr/models';
import { useOhlc, useTokenizedOhlc } from '@stackr/queries';
import { formatFiat } from '@stackr/services';
import { Button, Callout, Skeleton } from '@stackr/ui';
import { useState } from 'react';

import { TradingChart } from '@cteic/charts/react';

/** The chart's height where the page scrolls, and until its slot is measured. */
const CHART_HEIGHT = 600;
/** A short desktop window never squeezes the chart and its three panes below this. */
const MIN_CHART_HEIGHT = 360;
/** Up and down follow the theme's semantic colours, like the change figures beside the chart. */
const RISING_COLOR = 'var(--color-success)';
const FALLING_COLOR = 'var(--color-destructive)';
const PANE_HEIGHT = 90;

function formatUsd(value: number): string {
  return formatFiat(value, 'usd');
}

interface CandleChartBodyProps {
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  candles: Candle[];
  interval: CandleInterval;
  title: string;
  /** The chart's drawn height in pixels. */
  height?: number;
}

export function CandleChartBody({
  isLoading,
  isError,
  onRetry,
  candles,
  interval,
  title,
  height = CHART_HEIGHT,
}: CandleChartBodyProps) {
  if (isLoading) {
    return <Skeleton width="100%" height={height} />;
  }
  if (isError) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 px-4" style={{ height }}>
        <Callout variant="error" className="w-full">
          Couldn&apos;t load candles. The data source failed to respond.
        </Callout>
        <Button variant="outline" size="sm" onClick={onRetry}>
          Retry
        </Button>
      </div>
    );
  }
  if (!hasEnoughCandleHistory(candles.length)) {
    return (
      <div
        className="flex items-center justify-center text-sm text-muted-foreground"
        style={{ height }}
      >
        Not enough candle history for this interval.
      </div>
    );
  }
  return (
    <TradingChart
      key={interval}
      className="candle-chart"
      data={candles}
      variant="heikin-ashi"
      title={title}
      initialVisibleCount={VISIBLE_CANDLES}
      paneHeight={PANE_HEIGHT}
      height={height}
      formatValue={formatUsd}
      formatTime={(ms) => formatCandleAxisTime(ms, interval)}
      formatCrosshairTime={formatCrosshairTime}
      risingColor={RISING_COLOR}
      fallingColor={FALLING_COLOR}
    />
  );
}

function ChartHelp() {
  return (
    <p className="mt-2 text-xs text-muted-foreground">
      Scroll to zoom, drag to look back, double-click to return to the latest candle.
    </p>
  );
}

interface MarketCandleViewProps {
  chain?: Chain;
  tokenizedSymbol?: string;
}

/**
 * Heikin Ashi candles with Bollinger Bands, Volume, Awesome Oscillator and
 * RSI 14, powered by Kraken's public USD OHLC feed for both native chains and
 * Kraken tokenized equities/ETFs.
 *
 * On a wide screen the chart fills whatever height its module has and is
 * redrawn as the window grows. Elsewhere it keeps a fixed height.
 */
export function MarketCandleView({ chain, tokenizedSymbol }: MarketCandleViewProps) {
  const [interval, setInterval] = useState<CandleInterval>('1d');
  const isTokenized = Boolean(tokenizedSymbol);
  const cryptoQuery = useOhlc(chain ?? 'btc', interval, {
    enabled: !isTokenized && Boolean(chain),
  });
  const tokenizedQuery = useTokenizedOhlc(tokenizedSymbol ?? '', interval, {
    enabled: isTokenized,
  });
  const query = isTokenized ? tokenizedQuery : cryptoQuery;
  const title = tokenizedSymbol
    ? tokenizedCandleChartTitle(tokenizedSymbol)
    : candleChartTitle(chain ?? 'btc');

  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const measured = useElementHeight(slot);
  const height = Math.max(MIN_CHART_HEIGHT, measured ?? CHART_HEIGHT);

  return (
    <div data-testid="candle-chart" className="flex w-full flex-col xl:min-h-0 xl:flex-1">
      <CandleIntervalControls interval={interval} onChange={setInterval} />
      <div
        ref={setSlot}
        data-testid="candle-chart-slot"
        className="relative h-[600px] xl:h-auto xl:min-h-[360px] xl:flex-1"
      >
        <div className="absolute inset-0 overflow-x-clip">
          <CandleChartBody
            isLoading={query.isLoading}
            isError={query.isError}
            onRetry={() => {
              void query.refetch();
            }}
            candles={query.data ?? []}
            interval={interval}
            title={title}
            height={height}
          />
        </div>
      </div>
      <ChartHelp />
    </div>
  );
}
