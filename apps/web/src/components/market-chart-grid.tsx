'use client';

import { MarketModule } from '@/components/market-module';
import {
  isThinOrderBook,
  Orderbook,
  SyntheticDataBadge,
  ThinOrderBookNote,
} from '@/components/orderbook';
import { formatAxisTime } from '@/lib/chart-assets';
import {
  groupOf,
  moduleGroup,
  moduleLayout,
  moveModule,
  moveModuleInGroup,
  moveModuleTo,
  moveModuleToInGroup,
  sameOrder,
  type MarketModuleId,
  type ModuleGroup,
  type ModulePlacement,
} from '@/lib/market-layout';
import { useElementHeight } from '@/lib/use-element-height';
import { useInView } from '@/lib/use-in-view';
import { useMediaQuery } from '@/lib/use-media-query';
import type { DataPoint, PriceStudies, PriceStudySelection } from '@stackr/charts/core';
import { DepthChart, PriceChart, RSI_PANE_HEIGHT } from '@stackr/charts/react';
import type { Chain, Currency, OrderBook } from '@stackr/models';
import { formatFiat } from '@stackr/services';
import { Button, Callout, Skeleton } from '@stackr/ui';
import dynamic from 'next/dynamic';
import { useEffect, useRef, useState, type ReactNode } from 'react';

// The candle and stock-to-flow charts load only when their module scrolls
// into view, so they cost nothing on first load.
const MarketCandleView = dynamic(
  () => import('@/components/market-candle-view').then((module) => module.MarketCandleView),
  { ssr: false, loading: () => <Skeleton width="100%" height={600} /> }
);
const MarketStockToFlowView = dynamic(
  () =>
    import('@/components/market-stock-to-flow-view').then((module) => module.MarketStockToFlowView),
  { ssr: false, loading: () => <Skeleton width="100%" height={460} /> }
);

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
    <div
      ref={setSlot}
      data-testid="depth-chart"
      className="relative h-[260px] xl:h-auto xl:min-h-0 xl:flex-1"
    >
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

interface WhenInViewProps {
  placeholderHeight: number;
  /** Lets the wrapper pass a filling height down to a chart that grows. */
  className?: string;
  children: ReactNode;
}

/** Mounts its children, and so their data requests, once they near the viewport. */
function WhenInView({ placeholderHeight, className, children }: WhenInViewProps) {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const seen = useInView(element);
  return (
    <div ref={setElement} className={className}>
      {seen ? children : <Skeleton width="100%" height={placeholderHeight} />}
    </div>
  );
}

export const MODULE_NAMES: Record<MarketModuleId, string> = {
  price: 'Price chart',
  book: 'Order book',
  depth: 'Depth chart',
  candles: 'Heikin Ashi',
  'stock-to-flow': 'Stock-to-Flow',
};

// Literal class names, so the stylesheet carries every placement a layout
// can produce. Index 0 is unused: grid lines count from 1.
const COLUMN_START = ['', 'xl:col-start-1', 'xl:col-start-2'];
const COLUMN_SPAN = ['', 'xl:col-span-1', 'xl:col-span-2'];
const ROW_START = [
  '',
  'xl:row-start-1',
  'xl:row-start-2',
  'xl:row-start-3',
  'xl:row-start-4',
  'xl:row-start-5',
  'xl:row-start-6',
  'xl:row-start-7',
];
const ROW_SPAN = ['', 'xl:row-span-1', 'xl:row-span-2', 'xl:row-span-3'];

/** The desktop grid classes for one placement from `moduleLayout`. */
export function placementClass(place: ModulePlacement | undefined): string {
  if (!place) return '';
  return [
    COLUMN_START[place.column],
    COLUMN_SPAN[place.columnSpan],
    ROW_START[place.row],
    ROW_SPAN[place.rowSpan],
  ]
    .filter(Boolean)
    .join(' ');
}

/** The xl breakpoint, where the modules leave the single column for the grid. */
const DESKTOP_QUERY = '(min-width: 80rem)';

const GROUP_NAMES: Record<ModuleGroup, string> = {
  main: 'among the charts',
  side: 'in the side column',
};

interface MarketChartGridProps {
  chart: ChartBodyProps;
  selection: PriceStudySelection;
  onToggle: (study: keyof PriceStudySelection) => void;
  /** The asset has a Kraken feed, so it has a book and a depth chart. */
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
  /** The modules this asset supports. */
  modules: ReadonlySet<MarketModuleId>;
  /** Every module in the user's order, shown or not. */
  order: readonly MarketModuleId[];
  onOrderChange: (order: MarketModuleId[]) => void;
  /** The chain or tokenized symbol the candle module charts. */
  candleChain?: Chain;
  candleSymbol?: string;
  /** The price module's range buttons. */
  rangeControls?: ReactNode;
  /** A list of assets to pick from, drawn as a left column on a wide screen. */
  marketList?: ReactNode;
}

/**
 * The markets cockpit. Every chart the asset supports is a module, shown at
 * once in the user's order. Phones and tablets stack the modules in one
 * column and scroll the page. From the xl breakpoint the modules sit on a
 * grid that fills the window and scrolls on its own: the hero chart grows
 * with the window, the order book and depth chart keep a slim column on the
 * right, and the asset list sits on the left.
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
  modules,
  order,
  onOrderChange,
  candleChain,
  candleSymbol,
  rangeControls,
  marketList,
}: MarketChartGridProps) {
  const [announcement, setAnnouncement] = useState('');
  const visible = order.filter((id) => modules.has(id));
  // Explicit desktop placements from the order, so the grid shows modules in
  // the order the user saved instead of packing them into earlier gaps.
  const layout = moduleLayout(visible);
  // On the desktop grid the book and depth chart are pinned to the side
  // column, so a move stays inside its group: a move across groups would
  // change the saved order and nothing on screen. One column moves freely.
  const grouped = useMediaQuery(DESKTOP_QUERY);
  const gridRef = useRef<HTMLDivElement>(null);
  // The move button to focus once a keyboard move has re-rendered. Moving a
  // module moves its DOM node, and at either end the pressed button turns
  // disabled; both would otherwise drop focus to the page.
  const [refocus, setRefocus] = useState<{ id: MarketModuleId; delta: -1 | 1 } | null>(null);

  useEffect(() => {
    if (!refocus) return;
    const section = gridRef.current?.querySelector(`[data-module="${refocus.id}"]`);
    const buttons = section?.querySelectorAll<HTMLButtonElement>('button[data-move]');
    const pressed = Array.from(buttons ?? []).find(
      (button) => button.dataset.move === String(refocus.delta)
    );
    const sibling = Array.from(buttons ?? []).find((button) => button !== pressed);
    const target = pressed && !pressed.disabled ? pressed : sibling;
    target?.focus();
    setRefocus(null);
  }, [refocus, order]);

  /** The shown modules a move of `id` reorders among. */
  function scope(id: MarketModuleId): MarketModuleId[] {
    return grouped ? groupOf(visible, id) : visible;
  }

  function announce(next: MarketModuleId[], id: MarketModuleId) {
    const shown = next.filter((item) => modules.has(item));
    const among = grouped ? groupOf(shown, id) : shown;
    const where = `position ${String(among.indexOf(id) + 1)} of ${String(among.length)}`;
    const group = grouped ? ` ${GROUP_NAMES[moduleGroup(id)]}` : '';
    setAnnouncement(`${MODULE_NAMES[id]} moved to ${where}${group}`);
  }

  function move(id: MarketModuleId, delta: -1 | 1) {
    const next = grouped
      ? moveModuleInGroup(order, visible, id, delta)
      : moveModule(order, visible, id, delta);
    if (sameOrder(next, order)) return;
    onOrderChange(next);
    announce(next, id);
    setRefocus({ id, delta });
  }

  function drop(dragged: MarketModuleId, target: MarketModuleId) {
    const next = grouped
      ? moveModuleToInGroup(order, visible, dragged, target)
      : moveModuleTo(order, visible, dragged, target);
    if (sameOrder(next, order)) return;
    onOrderChange(next);
    announce(next, dragged);
  }

  function frame(id: MarketModuleId) {
    return {
      id,
      name: MODULE_NAMES[id],
      className: placementClass(layout.get(id)),
      position: scope(id).indexOf(id),
      count: scope(id).length,
      dragGroup: grouped ? moduleGroup(id) : 'all',
      onMove: move,
      onDrop: drop,
    };
  }

  function renderModule(id: MarketModuleId) {
    switch (id) {
      case 'price':
        return (
          <MarketModule
            key={id}
            {...frame(id)}
            title={`Price · ${assetLabel ?? '-'}`}
            controls={rangeControls}
            bodyClassName="flex flex-col xl:min-h-0 xl:flex-1"
          >
            <div data-testid="price-chart" className="flex w-full flex-col xl:min-h-0 xl:flex-1">
              <StudyControls
                selection={selection}
                studies={chart.studies}
                onToggle={onToggle}
                showHistoryHint={!chart.isLoading && !chart.isError}
                trailing={syntheticChart ? <SyntheticDataBadge /> : undefined}
              />
              <ChartSlot {...chart} />
            </div>
          </MarketModule>
        );
      case 'book':
        if (noLiveFeed || !isCrypto) {
          return (
            <MarketModule key={id} {...frame(id)} title="Order Book">
              <p className="text-sm text-muted-foreground">No live feed for this asset</p>
            </MarketModule>
          );
        }
        return (
          <MarketModule
            key={id}
            {...frame(id)}
            title={`Order Book · ${pair}`}
            flush={orderbook !== null}
            bodyClassName="xl:min-h-0 xl:flex-1"
          >
            {orderbook ? (
              <Orderbook orderbook={orderbook} synthetic={syntheticBook} embedded />
            ) : (
              <Skeleton width="100%" height={340} className="xl:h-full!" />
            )}
          </MarketModule>
        );
      case 'depth':
        return (
          <MarketModule
            key={id}
            {...frame(id)}
            title={`Depth Chart · ${assetLabel ?? '-'}`}
            controls={
              <>
                <span className="text-xs text-muted-foreground">Prices in USD</span>
                {syntheticBook && <SyntheticDataBadge />}
              </>
            }
            bodyClassName="flex flex-col xl:min-h-0 xl:flex-1"
          >
            {orderbook && !syntheticBook && isThinOrderBook(orderbook) && (
              <div className="mb-2">
                <ThinOrderBookNote />
              </div>
            )}
            <DepthSlot orderbook={orderbook} pair={pair} />
          </MarketModule>
        );
      case 'candles':
        return (
          <MarketModule
            key={id}
            {...frame(id)}
            title="Heikin Ashi"
            bodyClassName="flex flex-col xl:min-h-0 xl:flex-1"
          >
            <WhenInView placeholderHeight={600} className="flex flex-col xl:min-h-0 xl:flex-1">
              <MarketCandleView
                key={candleSymbol ?? candleChain}
                chain={candleChain}
                tokenizedSymbol={candleSymbol}
              />
            </WhenInView>
          </MarketModule>
        );
      case 'stock-to-flow':
        return (
          <MarketModule
            key={id}
            {...frame(id)}
            title="Stock-to-Flow"
            bodyClassName="xl:min-h-0 xl:flex-1 xl:overflow-y-auto"
          >
            <WhenInView placeholderHeight={460}>
              <MarketStockToFlowView />
            </WhenInView>
          </MarketModule>
        );
    }
  }

  return (
    <div className="flex flex-col gap-4 xl:min-h-0 xl:flex-[1_1_0px] xl:flex-row xl:gap-1.5">
      {marketList && <div className="hidden w-52 shrink-0 xl:flex xl:flex-col">{marketList}</div>}
      <div
        ref={gridRef}
        data-testid="market-terminal"
        className="grid min-w-0 grid-cols-1 gap-4 xl:min-h-0 xl:flex-1 xl:auto-rows-[max(14rem,calc((100%-0.75rem)/3))] xl:grid-cols-[minmax(0,1fr)_20rem] xl:gap-1.5 xl:overflow-y-auto"
      >
        {visible.map(renderModule)}
      </div>
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
