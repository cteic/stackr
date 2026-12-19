import type { Currency } from '@stackr/models';
import { useSyncExternalStore } from 'react';

export const SUPPORTED_CURRENCIES: readonly Currency[] = [
  'usd',
  'eur',
  'gbp',
  'jpy',
  'cad',
  'aud',
] as const;

export interface CurrencyStore {
  getState(): { currency: Currency };
  subscribe(listener: () => void): () => void;
  setCurrency(currency: Currency): void;
  cycleCurrency(): void;
}

export function createCurrencyStore(initial: Currency = 'usd'): CurrencyStore {
  let state: { currency: Currency } = { currency: initial };
  const listeners = new Set<() => void>();

  function emit(next: { currency: Currency }) {
    if (next.currency === state.currency) return;
    state = next;
    for (const listener of listeners) listener();
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setCurrency(currency: Currency) {
      emit({ currency });
    },
    cycleCurrency() {
      const currentIndex = SUPPORTED_CURRENCIES.indexOf(state.currency);
      const nextIndex = (currentIndex + 1) % SUPPORTED_CURRENCIES.length;
      const nextCurrency = SUPPORTED_CURRENCIES[nextIndex];
      if (nextCurrency !== undefined) {
        emit({ currency: nextCurrency });
      }
    },
  };
}

const currencyStore = createCurrencyStore('usd');

export function useCurrency() {
  const { currency } = useSyncExternalStore(
    currencyStore.subscribe,
    currencyStore.getState,
    currencyStore.getState
  );
  return {
    currency,
    setCurrency: currencyStore.setCurrency,
    cycleCurrency: currencyStore.cycleCurrency,
  };
}
