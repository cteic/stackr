import { CurrencySchema } from '@stackr/models';
import { describe, expect, it, vi } from 'vitest';

import { createCurrencyStore, SUPPORTED_CURRENCIES } from './currency-store';

describe('createCurrencyStore', () => {
  it('supports every Currency defined in @stackr/models', () => {
    expect(SUPPORTED_CURRENCIES).toEqual(CurrencySchema.options);
  });

  it('defaults initial state to usd and respects a custom initial currency', () => {
    const defaultStore = createCurrencyStore();
    expect(defaultStore.getState().currency).toBe('usd');

    const eurStore = createCurrencyStore('eur');
    expect(eurStore.getState().currency).toBe('eur');
  });

  it('updates currency via setCurrency and ignores duplicate updates', () => {
    const store = createCurrencyStore('usd');
    const listener = vi.fn();
    store.subscribe(listener);

    store.setCurrency('gbp');
    expect(store.getState().currency).toBe('gbp');
    expect(listener).toHaveBeenCalledTimes(1);

    store.setCurrency('gbp');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('cycles through all supported currencies and wraps around', () => {
    const store = createCurrencyStore('usd');
    const visited = [store.getState().currency];

    for (let i = 0; i < SUPPORTED_CURRENCIES.length; i += 1) {
      store.cycleCurrency();
      visited.push(store.getState().currency);
    }

    expect(visited).toEqual(['usd', 'eur', 'gbp', 'jpy', 'cad', 'aud', 'usd']);
  });

  it('notifies subscribers on change and stops after unsubscribe', () => {
    const store = createCurrencyStore('usd');
    const listener = vi.fn();
    const unsub = store.subscribe(listener);

    store.cycleCurrency();
    expect(store.getState().currency).toBe('eur');
    expect(listener).toHaveBeenCalledTimes(1);

    unsub();
    store.setCurrency('jpy');
    store.cycleCurrency();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getState().currency).toBe('cad');
  });
});
