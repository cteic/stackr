'use client';

import { MarketCandleView } from '@/components/market-candle-view';
import { MarketStockToFlowView } from '@/components/market-stock-to-flow-view';
import type { ChartView, ChartViewOption } from '@/lib/chart-views';
import type { Chain } from '@stackr/models';
import { Button } from '@stackr/ui';

interface ChartViewSwitchProps {
  views: ChartViewOption[];
  view: ChartView;
  onChange: (view: ChartView) => void;
}

/** Picks the chart drawn in the Markets card. Hidden when the asset has one view. */
export function ChartViewSwitch({ views, view, onChange }: ChartViewSwitchProps) {
  if (views.length < 2) return null;
  return (
    <div role="group" aria-label="Chart view" className="flex flex-wrap gap-2">
      {views.map(({ id, label }) => (
        <Button
          key={id}
          type="button"
          size="sm"
          variant={id === view ? 'primary' : 'outline'}
          aria-pressed={id === view}
          onClick={() => onChange(id)}
        >
          {label}
        </Button>
      ))}
    </div>
  );
}

interface AlternateChartProps {
  view: ChartView;
  chain: Chain | undefined;
  tokenizedSymbol?: string;
}

/** The chart for a view other than the price line, or nothing for the price line. */
export function AlternateChart({ view, chain, tokenizedSymbol }: AlternateChartProps) {
  if (view === 'candles' && tokenizedSymbol) {
    return <MarketCandleView tokenizedSymbol={tokenizedSymbol} />;
  }
  if (view === 'candles' && chain) return <MarketCandleView chain={chain} />;
  if (view === 'stock-to-flow') return <MarketStockToFlowView />;
  return null;
}
