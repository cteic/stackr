import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import {
  DEFAULT_MODULE_ORDER,
  MODULE_ORDER_STORAGE_KEY,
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
