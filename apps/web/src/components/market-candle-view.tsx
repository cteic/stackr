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
import type { Candle, CandleInterval, Chain } from '@stackr/models';
import { useOhlc, useTokenizedOhlc } from '@stackr/queries';
import { formatFiat } from '@stackr/services';
import { Button, Callout, Skeleton } from '@stackr/ui';
import { useState } from 'react';

import { TradingChart } from '@cteic/charts/react';

const CHART_HEIGHT = 600;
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
}

export function CandleChartBody({
  isLoading,
  isError,
  onRetry,
  candles,
  interval,
  title,
}: CandleChartBodyProps) {
  if (isLoading) {
    return <Skeleton width="100%" height={CHART_HEIGHT} />;
  }
  if (isError) {
    return (
      <div className="flex h-[600px] flex-col items-center justify-center gap-3 px-4">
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
      <div className="flex h-[600px] items-center justify-center text-sm text-muted-foreground">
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
      height={CHART_HEIGHT}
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

  return (
    <div data-testid="candle-chart" className="w-full">
      <CandleIntervalControls interval={interval} onChange={setInterval} />
      <CandleChartBody
        isLoading={query.isLoading}
        isError={query.isError}
        onRetry={() => {
          void query.refetch();
        }}
        candles={query.data ?? []}
        interval={interval}
        title={title}
      />
      <ChartHelp />
    </div>
  );
}
