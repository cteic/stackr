import { useSyncExternalStore } from 'react';

import { createUncertainPaymentStore } from './uncertain-payments';

const store = createUncertainPaymentStore();

export function useUncertainPayments() {
  const payments = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  return { payments, record: store.record, forget: store.forget };
}
