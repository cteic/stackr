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
