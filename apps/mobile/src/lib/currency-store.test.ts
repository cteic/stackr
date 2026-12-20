import { CurrencySchema } from '@stackr/models';
import { describe, expect, it } from 'vitest';

import type { SecureStorage } from './contracts/signer';
import { createCurrencyStore, DISPLAY_CURRENCY_KEY, SUPPORTED_CURRENCIES } from './currency-store';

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
    const observed: string[] = [];
    store.subscribe(() => {
      observed.push(store.getState().currency);
    });

    store.setCurrency('gbp');
    expect(store.getState().currency).toBe('gbp');
    expect(observed).toEqual(['gbp']);

    store.setCurrency('gbp');
    expect(observed).toEqual(['gbp']);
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
    const observed: string[] = [];
    const unsub = store.subscribe(() => {
      observed.push(store.getState().currency);
    });

    store.cycleCurrency();
    expect(store.getState().currency).toBe('eur');
    expect(observed).toEqual(['eur']);

    unsub();
    store.setCurrency('jpy');
    store.cycleCurrency();
    expect(observed).toEqual(['eur']);
    expect(store.getState().currency).toBe('cad');
  });
});

describe('display currency persistence', () => {
  function memoryStorage(): SecureStorage & { map: Map<string, string> } {
    const map = new Map<string, string>();
    return {
      map,
      get: async (key) => map.get(key) ?? null,
      set: async (key, value) => {
        map.set(key, value);
      },
      delete: async (key) => {
        map.delete(key);
      },
    };
  }

  it('saves the chosen currency and restores it in a new session', async () => {
    const storage = memoryStorage();
    const first = createCurrencyStore('usd', storage);
    first.setCurrency('gbp');
    await Promise.resolve();
    expect(storage.map.get(DISPLAY_CURRENCY_KEY)).toBe('gbp');

    const next = createCurrencyStore('usd', storage);
    await next.load();
    expect(next.getState().currency).toBe('gbp');
  });

  it('ignores an unknown saved value', async () => {
    const storage = memoryStorage();
    storage.map.set(DISPLAY_CURRENCY_KEY, 'doge');
    const store = createCurrencyStore('usd', storage);
    await store.load();
    expect(store.getState().currency).toBe('usd');
  });
});
