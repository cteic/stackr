import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import {
  DEFAULT_MODULE_ORDER,
  GRID_COLUMNS,
  heroModule,
  MODULE_ORDER_STORAGE_KEY,
  moduleGroup,
  moduleLayout,
  moveModule,
  moveModuleInGroup,
  moveModuleTo,
  moveModuleToInGroup,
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
      'candles',
      'depth',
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
    expect(moveModule(DEFAULT_MODULE_ORDER, DEFAULT_MODULE_ORDER, 'candles', -1)).toEqual(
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

  const MAIN = { column: 1, columnSpan: 1 };
  const SIDE = { column: 2, columnSpan: 1 };
  const FULL = { column: 1, columnSpan: 2 };

  it('makes the candles the hero, with the book over the depth chart beside them', () => {
    expect(Object.fromEntries(moduleLayout(DEFAULT_MODULE_ORDER))).toEqual({
      candles: { ...MAIN, row: 1, rowSpan: 3 },
      book: { ...SIDE, row: 1, rowSpan: 2 },
      depth: { ...SIDE, row: 3, rowSpan: 1 },
      price: { ...FULL, row: 4, rowSpan: 2 },
      'stock-to-flow': { ...FULL, row: 6, rowSpan: 3 },
    });
  });

  it('makes the first chart in the saved order the hero and runs the rest below', () => {
    const layout = moduleLayout(['price', 'book', 'depth', 'stock-to-flow', 'candles']);
    expect(Object.fromEntries(layout)).toEqual({
      price: { ...MAIN, row: 1, rowSpan: 3 },
      book: { ...SIDE, row: 1, rowSpan: 2 },
      depth: { ...SIDE, row: 3, rowSpan: 1 },
      'stock-to-flow': { ...FULL, row: 4, rowSpan: 3 },
      candles: { ...FULL, row: 7, rowSpan: 3 },
    });
  });

  it('puts the depth chart on top when it comes before the book', () => {
    const layout = moduleLayout(['candles', 'depth', 'book', 'price', 'stock-to-flow']);
    expect(layout.get('depth')).toEqual({ ...SIDE, row: 1, rowSpan: 1 });
    expect(layout.get('book')).toEqual({ ...SIDE, row: 2, rowSpan: 2 });
    expect(layout.get('candles')).toEqual({ ...MAIN, row: 1, rowSpan: 3 });
  });

  it('keeps the side column pinned wherever the book and depth chart sit in the order', () => {
    const layout = moduleLayout(['price', 'stock-to-flow', 'candles', 'depth', 'book']);
    expect(layout.get('depth')).toEqual({ ...SIDE, row: 1, rowSpan: 1 });
    expect(layout.get('book')).toEqual({ ...SIDE, row: 2, rowSpan: 2 });
    expect(layout.get('price')).toEqual({ ...MAIN, row: 1, rowSpan: 3 });
  });

  it('runs the hero the full width when there is no book', () => {
    expect(Object.fromEntries(moduleLayout(['candles', 'price']))).toEqual({
      candles: { ...FULL, row: 1, rowSpan: 3 },
      price: { ...FULL, row: 4, rowSpan: 2 },
    });
  });

  it('gives a lone book the whole side column', () => {
    const layout = moduleLayout(['candles', 'book', 'price']);
    expect(layout.get('book')).toEqual({ ...SIDE, row: 1, rowSpan: 3 });
  });

  it('makes the price line the hero for an asset with no candles', () => {
    const order = ['book', 'depth', 'price'] satisfies MarketModuleId[];
    expect(heroModule(order)).toBe('price');
    expect(moduleLayout(order).get('price')).toEqual({ ...MAIN, row: 1, rowSpan: 3 });
  });

  it('gives a lone module the whole window', () => {
    expect(Object.fromEntries(moduleLayout(['price']))).toEqual({
      price: { ...FULL, row: 1, rowSpan: 3 },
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

  it.each(Object.entries(sets))(
    'reads each group in the saved order, in every order, for a %s',
    (_, ids) => {
      for (const order of permutations(ids)) {
        const layout = moduleLayout(order);
        for (const group of ['main', 'side']) {
          const members = order.filter((id) => moduleGroup(id) === group);
          const reading = [...members].sort((a, b) => {
            const first = layout.get(a);
            const second = layout.get(b);
            if (!first || !second) throw new Error('a module has no place');
            return first.row - second.row || first.column - second.column;
          });
          expect(reading).toEqual(members);
        }
      }
    }
  );

  it.each(Object.entries(sets))(
    'changes the screen with every move a desktop allows, in every order, for a %s',
    (_, ids) => {
      const deltas: (-1 | 1)[] = [-1, 1];
      for (const order of permutations(ids)) {
        const before = JSON.stringify([...moduleLayout(order)]);
        for (const id of order) {
          for (const delta of deltas) {
            const next = moveModuleInGroup(order, order, id, delta);
            if (next.join() === order.join()) continue;
            expect(
              JSON.stringify([...moduleLayout(next)]),
              `${order.join()} ${id} ${delta}`
            ).not.toBe(before);
          }
        }
      }
    }
  );
});

describe('moving within a group', () => {
  it('swaps the hero with the next chart, skipping the side column', () => {
    expect(moveModuleInGroup(DEFAULT_MODULE_ORDER, DEFAULT_MODULE_ORDER, 'candles', 1)).toEqual([
      'price',
      'book',
      'depth',
      'candles',
      'stock-to-flow',
    ]);
  });

  it('swaps the book and the depth chart', () => {
    expect(moveModuleInGroup(DEFAULT_MODULE_ORDER, DEFAULT_MODULE_ORDER, 'book', 1)).toEqual([
      'candles',
      'depth',
      'book',
      'price',
      'stock-to-flow',
    ]);
  });

  it('leaves the order alone with no neighbour in the group', () => {
    expect(moveModuleInGroup(DEFAULT_MODULE_ORDER, DEFAULT_MODULE_ORDER, 'depth', 1)).toEqual(
      DEFAULT_MODULE_ORDER
    );
    expect(moveModuleInGroup(DEFAULT_MODULE_ORDER, DEFAULT_MODULE_ORDER, 'book', -1)).toEqual(
      DEFAULT_MODULE_ORDER
    );
  });

  it('skips hidden modules of the group', () => {
    const order = ['candles', 'book', 'depth', 'stock-to-flow', 'price'] satisfies MarketModuleId[];
    const visible = ['candles', 'book', 'depth', 'price'] satisfies MarketModuleId[];
    expect(moveModuleInGroup(order, visible, 'candles', 1)).toEqual([
      'price',
      'book',
      'depth',
      'stock-to-flow',
      'candles',
    ]);
  });

  it('drops a module onto one of its own group', () => {
    expect(
      moveModuleToInGroup(DEFAULT_MODULE_ORDER, DEFAULT_MODULE_ORDER, 'stock-to-flow', 'candles')
    ).toEqual(['stock-to-flow', 'book', 'depth', 'candles', 'price']);
  });

  it('ignores a drop onto the other group', () => {
    expect(
      moveModuleToInGroup(DEFAULT_MODULE_ORDER, DEFAULT_MODULE_ORDER, 'book', 'candles')
    ).toEqual(DEFAULT_MODULE_ORDER);
  });
});
