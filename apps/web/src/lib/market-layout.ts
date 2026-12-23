import { useCallback, useEffect, useState } from 'react';

import type { ChartAsset } from './chart-assets';
import { availableChartViews } from './chart-views';

/** The panels of the markets cockpit, each drawn as its own module. */
export type MarketModuleId = 'price' | 'book' | 'depth' | 'candles' | 'stock-to-flow';

/**
 * Reads like a trading desk: the candle chart first, with the book and the
 * depth chart in a slim column beside it. The price line and the models follow.
 */
export const DEFAULT_MODULE_ORDER: readonly MarketModuleId[] = [
  'candles',
  'book',
  'depth',
  'price',
  'stock-to-flow',
];

// v2: the default order changed with the trading layout. An order saved under
// v1 put the price line first, which would push the candle chart off screen.
export const MODULE_ORDER_STORAGE_KEY = 'stackr.market-layout.v2';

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

/**
 * The desktop grid has two columns: a main one that takes every spare pixel
 * and a slim fixed one on the right. Rows are a third of the window.
 */
export const GRID_COLUMNS = 2;
const MAIN_COLUMN = 1;
const SIDE_COLUMN = 2;
/** The hero chart, and the side column beside it, fill the window. */
const HERO_ROWS = 3;

/**
 * The two groups of the desktop cockpit. The order book and the depth chart
 * share the slim side column; the charts share the main one. A desktop move
 * stays inside its group, so every move changes what the user sees.
 */
export type ModuleGroup = 'main' | 'side';

export function moduleGroup(id: MarketModuleId): ModuleGroup {
  return id === 'book' || id === 'depth' ? 'side' : 'main';
}

/** The shown modules of the group `id` belongs to, in the saved order. */
export function groupOf(visible: readonly MarketModuleId[], id: MarketModuleId): MarketModuleId[] {
  const group = moduleGroup(id);
  return visible.filter((item) => moduleGroup(item) === group);
}

/**
 * Rows a module takes below the hero, full width. In the side column the
 * first module takes its rows here and the last one takes what is left.
 */
const MODULE_ROWS: Record<MarketModuleId, number> = {
  price: 2,
  book: 2,
  depth: 1,
  candles: 3,
  'stock-to-flow': 3,
};

/**
 * The module that fills the main column for the window's height: the first
 * shown chart in the saved order. With the default order that is the candle
 * chart, and the price line for an asset with no candles.
 */
export function heroModule(visible: readonly MarketModuleId[]): MarketModuleId | undefined {
  return visible.find((id) => moduleGroup(id) === 'main');
}

/**
 * Desktop placements for the shown modules in the user's order. The hero
 * fills the main column for three rows, or the full width when the side
 * column is empty. The order book and the depth chart stack beside it in
 * their saved order, together as tall as the hero. The other charts run the
 * full width below the hero, in their saved order.
 */
export function moduleLayout(
  visible: readonly MarketModuleId[]
): ReadonlyMap<MarketModuleId, ModulePlacement> {
  const placements = new Map<MarketModuleId, ModulePlacement>();
  const side = visible.filter((id) => moduleGroup(id) === 'side');
  const [hero, ...below] = visible.filter((id) => moduleGroup(id) === 'main');
  let row = 1;
  if (hero) {
    placements.set(hero, {
      column: MAIN_COLUMN,
      columnSpan: side.length > 0 ? 1 : GRID_COLUMNS,
      row,
      rowSpan: HERO_ROWS,
    });
    let sideRow = row;
    side.forEach((id, index) => {
      const rowSpan = index === side.length - 1 ? HERO_ROWS + 1 - sideRow : MODULE_ROWS[id];
      placements.set(id, { column: SIDE_COLUMN, columnSpan: 1, row: sideRow, rowSpan });
      sideRow += rowSpan;
    });
    row += HERO_ROWS;
  } else {
    below.unshift(...side);
  }
  for (const id of below) {
    placements.set(id, {
      column: MAIN_COLUMN,
      columnSpan: GRID_COLUMNS,
      row,
      rowSpan: MODULE_ROWS[id],
    });
    row += MODULE_ROWS[id];
  }
  return placements;
}

/** Swap a shown module with its shown neighbour in the same group. */
export function moveModuleInGroup(
  order: readonly MarketModuleId[],
  visible: readonly MarketModuleId[],
  id: MarketModuleId,
  delta: -1 | 1
): MarketModuleId[] {
  return moveModule(order, groupOf(visible, id), id, delta);
}

/**
 * Put a dragged module in the place of a module of its own group. A drop on
 * the other group leaves the order alone: the side column is pinned, so the
 * move could not show.
 */
export function moveModuleToInGroup(
  order: readonly MarketModuleId[],
  visible: readonly MarketModuleId[],
  id: MarketModuleId,
  target: MarketModuleId
): MarketModuleId[] {
  if (moduleGroup(id) !== moduleGroup(target)) return [...order];
  return moveModuleTo(order, groupOf(visible, id), id, target);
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
