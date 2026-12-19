import { useEffect, useSyncExternalStore } from 'react';

import { getSignerStorage, onLocalKeysChanging } from './local-wallet-singleton';
import { createUncertainPaymentStore } from './uncertain-payments';

const store = createUncertainPaymentStore({ storage: getSignerStorage() });

onLocalKeysChanging(() => store.clear());

export function useUncertainPayments() {
  const payments = useSyncExternalStore(store.subscribe, store.getState, store.getState);

  useEffect(() => {
    void store.load();
  }, []);

  return { payments, record: store.record, forget: store.forget, find: store.find };
}
