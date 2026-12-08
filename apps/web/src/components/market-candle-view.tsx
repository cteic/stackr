'use client';

import { formatAxisTime } from '@/lib/chart-assets';
import { CANDLE_INTERVALS, candleAxisDays, VISIBLE_CANDLES } from '@/lib/chart-views';
import type { Candle, CandleInterval, Chain } from '@stackr/models';
import { useOhlc } from '@stackr/queries';
import { formatFiat } from '@stackr/services';
import { Button, Callout, Skeleton } from '@stackr/ui';
import { useState } from 'react';

import { CandlestickChart } from '@cteic/charts/react';

const CHART_HEIGHT = 560;
const PANE_HEIGHT = 110;
// Fewer candles than this and neither indicator has finished warming up.
const MIN_CANDLES = 40;

function formatUsd(value: number): string {
  return formatFiat(value, 'usd');
}

interface CandleChartBodyProps {
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  candles: Candle[];
  interval: CandleInterval;
}

export function CandleChartBody({
  isLoading,
  isError,
  onRetry,
  candles,
  interval,
}: CandleChartBodyProps) {
  if (isLoading) {
    return <Skeleton width="100%" height={CHART_HEIGHT} />;
  }
  if (isError) {
    return (
      <div className="flex h-[560px] flex-col items-center justify-center gap-3 px-4">
        <Callout variant="error" className="w-full">
          Couldn&apos;t load candles. The data source failed to respond.
        </Callout>
        <Button variant="outline" size="sm" onClick={onRetry}>
          Retry
        </Button>
      </div>
    );
  }
  if (candles.length < MIN_CANDLES) {
    return (
      <div className="flex h-[560px] items-center justify-center text-sm text-muted-foreground">
        Not enough candle history for this interval.
      </div>
    );
  }
  const axisDays = candleAxisDays(interval);
  return (
    <CandlestickChart
      data={candles}
      variant="heikin-ashi"
      visibleCount={VISIBLE_CANDLES}
      accelerator={{ height: PANE_HEIGHT }}
      dmi={{ height: PANE_HEIGHT }}
      height={CHART_HEIGHT}
      formatValue={formatUsd}
      formatTime={(ms) => formatAxisTime(ms, axisDays)}
    />
  );
}

const LEGEND: { swatch: string; text: string }[] = [
  { swatch: 'bg-[#00b275]', text: 'Green: rising candle, momentum building, buyers (+DI)' },
  { swatch: 'bg-[#e53935]', text: 'Red: falling candle, momentum fading, sellers (-DI)' },
  { swatch: 'bg-[#26c6da]', text: 'Blue: trend strength (ADX). Above 25 is a trend' },
];

function ColourKey() {
  return (
    <ul aria-label="Colour key" className="mt-3 space-y-1 text-xs text-muted-foreground">
      {LEGEND.map(({ swatch, text }) => (
        <li key={text} className="flex items-center gap-2">
          <span aria-hidden className={`inline-block h-2 w-2 rounded-full ${swatch}`} />
          {text}
        </li>
      ))}
    </ul>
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
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="Candle interval" className="flex flex-wrap gap-2">
          {CANDLE_INTERVALS.map(({ value, label }) => (
            <Button
              key={value}
              type="button"
              size="sm"
              variant={value === interval ? 'primary' : 'outline'}
              aria-pressed={value === interval}
              onClick={() => setInterval(value)}
            >
              {label}
            </Button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Candles are quoted in USD.</p>
      </div>
      <CandleChartBody
        isLoading={query.isLoading}
        isError={query.isError}
        onRetry={() => {
          void query.refetch();
        }}
        candles={query.data ?? []}
        interval={interval}
      />
      <ColourKey />
    </div>
  );
}
