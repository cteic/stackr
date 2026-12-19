import type { PendingBroadcast } from './send-flow';

/**
 * Payments whose broadcast got no clear answer. While one is listed, the
 * send screen will not build and sign the same payment again; it offers to
 * send the same signed bytes instead. Held in memory for the app session.
 */
export interface UncertainPayment {
  key: string;
  pending: PendingBroadcast;
  feeDisplay: string;
  reason: string;
}

export interface UncertainPaymentStore {
  getState(): readonly UncertainPayment[];
  subscribe(listener: () => void): () => void;
  record(payment: UncertainPayment): void;
  forget(key: string): void;
  find(key: string): UncertainPayment | undefined;
}

export function createUncertainPaymentStore(): UncertainPaymentStore {
  let state: readonly UncertainPayment[] = [];
  const listeners = new Set<() => void>();

  function emit(next: readonly UncertainPayment[]): void {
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
    record(payment) {
      emit([...state.filter((entry) => entry.key !== payment.key), payment]);
    },
    forget(key) {
      if (!state.some((entry) => entry.key === key)) return;
      emit(state.filter((entry) => entry.key !== key));
    },
    find: (key) => state.find((entry) => entry.key === key),
  };
}
