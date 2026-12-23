import { useCallback, useEffect, useState } from 'react';

import type { ChartAsset } from './chart-assets';
import { availableChartViews } from './chart-views';

/** The panels of the markets cockpit, each drawn as its own module. */
export type MarketModuleId = 'price' | 'book' | 'depth' | 'candles' | 'stock-to-flow';

/** Reads like a trading desk: the price chart first, the book beside it. */
export const DEFAULT_MODULE_ORDER: readonly MarketModuleId[] = [
  'price',
  'book',
  'depth',
  'candles',
  'stock-to-flow',
];

export const MODULE_ORDER_STORAGE_KEY = 'stackr.market-layout.v1';

export function isMarketModuleId(value: unknown): value is MarketModuleId {
  return DEFAULT_MODULE_ORDER.some((id) => id === value);
}

/**
 * A stored order made safe to use: unknown ids and repeats are dropped and
 * any module missing from it is added back in its default place at the end.
 */
export function parseModuleOrder(raw: unknown): MarketModuleId[] {
  const saved = Array.isArray(raw) ? raw.filter(isMarketModuleId) : [];
  const order = [...new Set(saved)];
  for (const id of DEFAULT_MODULE_ORDER) {
    if (!order.includes(id)) order.push(id);
  }
  return order;
}

export function readModuleOrder(): MarketModuleId[] {
  try {
    const raw = window.localStorage.getItem(MODULE_ORDER_STORAGE_KEY);
    return parseModuleOrder(raw ? JSON.parse(raw) : null);
  } catch {
    return [...DEFAULT_MODULE_ORDER];
  }
}

export function saveModuleOrder(order: readonly MarketModuleId[]): void {
  try {
    window.localStorage.setItem(MODULE_ORDER_STORAGE_KEY, JSON.stringify(order));
  } catch {
    // Storage can be full or blocked; the order still holds for this visit.
  }
}

export function clearModuleOrder(): void {
  try {
    window.localStorage.removeItem(MODULE_ORDER_STORAGE_KEY);
  } catch {
    // Nothing stored to clear.
  }
}

interface ModuleSupport {
  /** The asset has a live Kraken feed, so it has a book and a depth chart. */
  hasBook: boolean;
  /** The asset has no known feed: its book module says so instead. */
  noLiveFeed: boolean;
}

/** The modules an asset can fill. A view it does not support has no module. */
export function supportedModules(
  asset: ChartAsset | undefined,
  { hasBook, noLiveFeed }: ModuleSupport
): Set<MarketModuleId> {
  const modules = new Set<MarketModuleId>(['price']);
  if (hasBook || noLiveFeed) modules.add('book');
  if (hasBook) modules.add('depth');
  for (const view of availableChartViews(asset)) {
    if (view.id === 'candles') modules.add('candles');
    if (view.id === 'stock-to-flow') modules.add('stock-to-flow');
  }
  return modules;
}

/**
 * Write `visibleNext`, a new order of the shown modules, back into the full
 * order. Hidden modules keep their places.
 */
function mergeVisible(
  order: readonly MarketModuleId[],
  visibleNext: readonly MarketModuleId[]
): MarketModuleId[] {
  const shown = new Set(visibleNext);
  let next = 0;
  return order.map((id) => (shown.has(id) ? (visibleNext[next++] ?? id) : id));
}

export function sameOrder(a: readonly MarketModuleId[], b: readonly MarketModuleId[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

/** Swap a shown module with its shown neighbour, `delta` places away. */
export function moveModule(
  order: readonly MarketModuleId[],
  visible: readonly MarketModuleId[],
  id: MarketModuleId,
  delta: -1 | 1
): MarketModuleId[] {
  const from = visible.indexOf(id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= visible.length) return [...order];
  const visibleNext = [...visible];
  visibleNext[from] = visible[to];
  visibleNext[to] = id;
  return mergeVisible(order, visibleNext);
}

/** Put a dragged module in the place of the module it was dropped on. */
export function moveModuleTo(
  order: readonly MarketModuleId[],
  visible: readonly MarketModuleId[],
  id: MarketModuleId,
  target: MarketModuleId
): MarketModuleId[] {
  const to = visible.indexOf(target);
  if (id === target || to < 0 || !visible.includes(id)) return [...order];
  const visibleNext = visible.filter((item) => item !== id);
  visibleNext.splice(to, 0, id);
  return mergeVisible(order, visibleNext);
}

/** Where a module sits on the desktop grid, in grid lines and spans. */
export interface ModulePlacement {
  column: number;
  columnSpan: number;
  row: number;
  rowSpan: number;
}

/** The desktop grid is twelve columns; a band of modules is three rows tall. */
export const GRID_COLUMNS = 12;
const BAND_ROWS = 3;

const NATURAL_WIDTH: Record<MarketModuleId, number> = {
  price: 9,
  book: 3,
  depth: 9,
  candles: 6,
  'stock-to-flow': 6,
};

/** Which module in a band widens to fill the columns its neighbours leave. */
const STRETCH_ORDER: readonly MarketModuleId[] = [
  'price',
  'candles',
  'stock-to-flow',
  'depth',
  'book',
];

interface Band {
  ids: MarketModuleId[];
  /** The depth chart sits under the price chart, which closes the band. */
  stacked: boolean;
}

/**
 * Split the shown modules, in order, into bands that fit across the grid. A
 * depth chart that follows the price chart in the same band goes under it,
 * and nothing follows it in that band, so the band still reads in order.
 */
function bands(visible: readonly MarketModuleId[]): Band[] {
  const result: Band[] = [];
  let current: Band | null = null;
  let width = 0;
  for (const id of visible) {
    if (current && !current.stacked && id === 'depth' && current.ids.includes('price')) {
      current.ids.push(id);
      current.stacked = true;
      continue;
    }
    if (!current || current.stacked || width + NATURAL_WIDTH[id] > GRID_COLUMNS) {
      current = { ids: [], stacked: false };
      result.push(current);
      width = 0;
    }
    current.ids.push(id);
    width += NATURAL_WIDTH[id];
  }
  return result;
}

/**
 * Desktop placements for the shown modules in the user's order. Bands fill
 * the grid top to bottom and each band fills its row left to right, so the
 * modules read in the saved order and leave no empty cells. The default
 * order puts the price chart large, the book beside it at full height and
 * the depth chart under the price chart.
 */
export function moduleLayout(
  visible: readonly MarketModuleId[]
): ReadonlyMap<MarketModuleId, ModulePlacement> {
  const placements = new Map<MarketModuleId, ModulePlacement>();
  let row = 1;
  for (const band of bands(visible)) {
    const across = band.ids.filter((id) => !(band.stacked && id === 'depth'));
    const used = across.reduce((sum, id) => sum + NATURAL_WIDTH[id], 0);
    const stretch = STRETCH_ORDER.find((id) => across.includes(id));
    const height = across.length === 1 && across[0] === 'depth' ? 1 : BAND_ROWS;
    let column = 1;
    for (const id of across) {
      const columnSpan = NATURAL_WIDTH[id] + (id === stretch ? GRID_COLUMNS - used : 0);
      const underPrice = id === 'price' && band.stacked;
      placements.set(id, { column, columnSpan, row, rowSpan: underPrice ? height - 1 : height });
      if (underPrice) {
        placements.set('depth', { column, columnSpan, row: row + height - 1, rowSpan: 1 });
      }
      column += columnSpan;
    }
    row += height;
  }
  return placements;
}

/**
 * The cockpit's module order. The server and the first client render use the
 * default; the saved order is applied after mount, so hydration matches.
 */
export function useModuleOrder() {
  const [order, setOrder] = useState<MarketModuleId[]>([...DEFAULT_MODULE_ORDER]);

  useEffect(() => {
    setOrder(readModuleOrder());
  }, []);

  const update = useCallback((next: MarketModuleId[]) => {
    setOrder(next);
    saveModuleOrder(next);
  }, []);

  const reset = useCallback(() => {
    setOrder([...DEFAULT_MODULE_ORDER]);
    clearModuleOrder();
  }, []);

  return { order, update, reset };
}
