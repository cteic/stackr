import { useSyncExternalStore } from 'react';

export interface PrivacyStore {
  getState(): { hideBalances: boolean };
  subscribe(listener: () => void): () => void;
  toggle(): void;
  setHidden(hidden: boolean): void;
}

export function createPrivacyStore(initialHidden = false): PrivacyStore {
  let state = { hideBalances: initialHidden };
  const listeners = new Set<() => void>();

  function emit(next: { hideBalances: boolean }) {
    if (next.hideBalances === state.hideBalances) return;
    state = next;
    for (const listener of listeners) listener();
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    toggle() {
      emit({ hideBalances: !state.hideBalances });
    },
    setHidden(hidden: boolean) {
      emit({ hideBalances: hidden });
    },
  };
}

const privacyStore = createPrivacyStore(false);

export function usePrivacySettings() {
  const { hideBalances } = useSyncExternalStore(
    privacyStore.subscribe,
    privacyStore.getState,
    privacyStore.getState
  );
  return {
    hideBalances,
    toggleHideBalances: privacyStore.toggle,
    setHideBalances: privacyStore.setHidden,
  };
}
