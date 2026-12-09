'use client';

import { CandleIntervalControls } from '@/components/candle-interval-controls';
import { formatAxisTime } from '@/lib/chart-assets';
import {
  candleAxisDays,
  candleChartTitle,
  formatCrosshairTime,
  hasEnoughCandleHistory,
  VISIBLE_CANDLES,
} from '@/lib/chart-views';
import type { Candle, CandleInterval, Chain } from '@stackr/models';
import { useOhlc } from '@stackr/queries';
import { formatFiat } from '@stackr/services';
import { Button, Callout, Skeleton } from '@stackr/ui';
import { useState } from 'react';

import { TradingChart } from '@cteic/charts/react';

const CHART_HEIGHT = 600;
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
  const axisDays = candleAxisDays(interval);
  return (
    <TradingChart
      key={interval}
      data={candles}
      variant="heikin-ashi"
      title={title}
      initialVisibleCount={VISIBLE_CANDLES}
      paneHeight={PANE_HEIGHT}
      height={CHART_HEIGHT}
      formatValue={formatUsd}
      formatTime={(ms) => formatAxisTime(ms, axisDays)}
      formatCrosshairTime={formatCrosshairTime}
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
  chain: Chain;
}

/**
 * Heikin Ashi candles with the Accelerator Oscillator and the Directional
 * Movement Index, the only two indicators this view offers. Candles are
 * always quoted in USD.
 */
export function MarketCandleView({ chain }: MarketCandleViewProps) {
  const [interval, setInterval] = useState<CandleInterval>('1d');
  const query = useOhlc(chain, interval);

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
        title={candleChartTitle(chain)}
      />
      <ChartHelp />
    </div>
  );
}
