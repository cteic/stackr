import { CurrencySchema, type Currency } from '@stackr/models';

import type { SecureStorage } from './contracts/signer';

/** Saved next to the backup flags: a plain, non-secret display preference. */
export const DISPLAY_CURRENCY_KEY = 'stackr.display_currency.v1';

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
  /** Read the saved choice; a missing or unknown value keeps the current one. */
  load(): Promise<void>;
}

export function createCurrencyStore(
  initial: Currency = 'usd',
  storage?: SecureStorage
): CurrencyStore {
  let state: { currency: Currency } = { currency: initial };
  const listeners = new Set<() => void>();
  // A choice made before the saved value arrives wins over the saved value.
  let chosen = false;

  function apply(next: { currency: Currency }) {
    if (next.currency === state.currency) return;
    state = next;
    for (const listener of listeners) listener();
  }

  function emit(next: { currency: Currency }) {
    chosen = true;
    if (next.currency === state.currency) return;
    apply(next);
    void storage?.set(DISPLAY_CURRENCY_KEY, next.currency).catch(() => undefined);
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
    async load() {
      if (storage === undefined) return;
      const raw = await storage.get(DISPLAY_CURRENCY_KEY).catch(() => null);
      const parsed = CurrencySchema.safeParse(raw);
      if (parsed.success && !chosen) apply({ currency: parsed.data });
    },
  };
}
