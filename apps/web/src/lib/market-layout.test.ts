import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import {
  DEFAULT_MODULE_ORDER,
  GRID_COLUMNS,
  MODULE_ORDER_STORAGE_KEY,
  moduleLayout,
  moveModule,
  moveModuleTo,
  parseModuleOrder,
  readModuleOrder,
  supportedModules,
  useModuleOrder,
  type MarketModuleId,
} from './market-layout';

afterEach(() => window.localStorage.clear());

describe('parseModuleOrder', () => {
  it('keeps a valid saved order', () => {
    const saved = ['depth', 'price', 'book', 'stock-to-flow', 'candles'];
    expect(parseModuleOrder(saved)).toEqual(saved);
  });

  it('drops unknown ids and repeats, and adds missing modules back at the end', () => {
    expect(parseModuleOrder(['book', 'chat', 'book', 7, 'price'])).toEqual([
      'book',
      'price',
      'depth',
      'candles',
      'stock-to-flow',
    ]);
  });

  it('falls back to the default order for data that is not a list', () => {
    expect(parseModuleOrder({ price: 1 })).toEqual(DEFAULT_MODULE_ORDER);
    expect(parseModuleOrder(null)).toEqual(DEFAULT_MODULE_ORDER);
  });
});

describe('readModuleOrder', () => {
  it('reads the default order from unparsable storage', () => {
    window.localStorage.setItem(MODULE_ORDER_STORAGE_KEY, '{not json');
    expect(readModuleOrder()).toEqual(DEFAULT_MODULE_ORDER);
  });
});

describe('useModuleOrder', () => {
  it('saves a new order, restores it on the next visit and resets it', () => {
    const first = renderHook(() => useModuleOrder());
    expect(first.result.current.order).toEqual(DEFAULT_MODULE_ORDER);
    const next = moveModule(DEFAULT_MODULE_ORDER, DEFAULT_MODULE_ORDER, 'depth', -1);
    act(() => first.result.current.update(next));
    first.unmount();

    const second = renderHook(() => useModuleOrder());
    expect(second.result.current.order).toEqual(next);
    act(() => second.result.current.reset());
    expect(second.result.current.order).toEqual(DEFAULT_MODULE_ORDER);
    expect(window.localStorage.getItem(MODULE_ORDER_STORAGE_KEY)).toBeNull();
  });
});

describe('supportedModules', () => {
  it('gives bitcoin every module', () => {
    const modules = supportedModules(
      { kind: 'crypto', chain: 'btc', label: 'Bitcoin (BTC)' },
      { hasBook: true, noLiveFeed: false }
    );
    expect([...modules].sort()).toEqual([...DEFAULT_MODULE_ORDER].sort());
  });

  it('filters out what an asset cannot show', () => {
    const eth = supportedModules(
      { kind: 'crypto', chain: 'eth', label: 'Ethereum (ETH)' },
      { hasBook: true, noLiveFeed: false }
    );
    expect(eth.has('stock-to-flow')).toBe(false);
    const stock = supportedModules(
      { kind: 'stock', symbol: 'AAPL', label: 'AAPL' },
      { hasBook: false, noLiveFeed: false }
    );
    expect([...stock]).toEqual(['price']);
  });
});

describe('moving modules', () => {
  it('moves a module to where it was dropped, leaving hidden modules in place', () => {
    const order: MarketModuleId[] = ['price', 'stock-to-flow', 'book', 'depth', 'candles'];
    const visible = order.filter((id) => id !== 'stock-to-flow');
    expect(moveModuleTo(order, visible, 'candles', 'price')).toEqual([
      'candles',
      'stock-to-flow',
      'price',
      'book',
      'depth',
    ]);
  });

  it('leaves the order alone for a move past either end', () => {
    expect(moveModule(DEFAULT_MODULE_ORDER, DEFAULT_MODULE_ORDER, 'price', -1)).toEqual(
      DEFAULT_MODULE_ORDER
    );
  });
});

describe('moduleLayout', () => {
  const sets: Record<string, MarketModuleId[]> = {
    stock: ['price'],
    'no feed': ['price', 'book', 'candles'],
    'crypto or fund': ['price', 'book', 'depth', 'candles'],
    bitcoin: [...DEFAULT_MODULE_ORDER],
  };

  function permutations(ids: readonly MarketModuleId[]): MarketModuleId[][] {
    if (ids.length <= 1) return [[...ids]];
    return ids.flatMap((id, index) =>
      permutations([...ids.slice(0, index), ...ids.slice(index + 1)]).map((rest) => [id, ...rest])
    );
  }

  it('keeps the default desktop layout: price large, book beside it, depth under price', () => {
    const layout = moduleLayout(DEFAULT_MODULE_ORDER);
    expect(Object.fromEntries(layout)).toEqual({
      price: { column: 1, columnSpan: 9, row: 1, rowSpan: 2 },
      book: { column: 10, columnSpan: 3, row: 1, rowSpan: 3 },
      depth: { column: 1, columnSpan: 9, row: 3, rowSpan: 1 },
      candles: { column: 1, columnSpan: 6, row: 4, rowSpan: 3 },
      'stock-to-flow': { column: 7, columnSpan: 6, row: 4, rowSpan: 3 },
    });
  });

  it.each(Object.entries(sets))(
    'fills every cell exactly once, in every order, for a %s',
    (_, ids) => {
      for (const order of permutations(ids)) {
        const layout = moduleLayout(order);
        const cells = new Map<string, MarketModuleId>();
        let lastRow = 0;
        for (const [id, place] of layout) {
          lastRow = Math.max(lastRow, place.row + place.rowSpan - 1);
          for (let row = place.row; row < place.row + place.rowSpan; row++) {
            for (let col = place.column; col < place.column + place.columnSpan; col++) {
              expect(cells.has(`${row}:${col}`), `${order.join()} overlaps at ${row}:${col}`).toBe(
                false
              );
              cells.set(`${row}:${col}`, id);
            }
          }
        }
        expect([...layout.keys()].sort()).toEqual([...order].sort());
        expect(cells.size, `${order.join()} leaves a hole`).toBe(lastRow * GRID_COLUMNS);
      }
    }
  );

  it.each(Object.entries(sets))('reads in the saved order, in every order, for a %s', (_, ids) => {
    for (const order of permutations(ids)) {
      const layout = moduleLayout(order);
      const reading = [...order].sort((a, b) => {
        const first = layout.get(a);
        const second = layout.get(b);
        if (!first || !second) throw new Error('a module has no place');
        return first.row - second.row || first.column - second.column;
      });
      expect(reading).toEqual(order);
    }
  });

  it('moves the order book on screen when it moves later from the default', () => {
    const before = moduleLayout(DEFAULT_MODULE_ORDER).get('book');
    const after = moduleLayout(moveModule(DEFAULT_MODULE_ORDER, DEFAULT_MODULE_ORDER, 'book', 1));
    expect(after.get('book')).not.toEqual(before);
    expect(after.get('price')).toEqual({ column: 1, columnSpan: 12, row: 1, rowSpan: 2 });
    expect(after.get('depth')).toEqual({ column: 1, columnSpan: 12, row: 3, rowSpan: 1 });
    expect(after.get('book')).toEqual({ column: 1, columnSpan: 3, row: 4, rowSpan: 3 });
  });
});
