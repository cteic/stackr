import { useEffect, useSyncExternalStore } from 'react';

import { createCurrencyStore } from './currency-store';
import { getSignerStorage } from './local-wallet-singleton';

const currencyStore = createCurrencyStore('usd', getSignerStorage());
let loadStarted = false;

export function useCurrency() {
  useEffect(() => {
    if (loadStarted) return;
    loadStarted = true;
    void currencyStore.load();
  }, []);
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
