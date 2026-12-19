import * as Crypto from 'expo-crypto';
import { useEffect, useSyncExternalStore } from 'react';

import { getSignerStorage } from './local-wallet-singleton';
import { createWatchStore } from './watch-store';

const watchStore = createWatchStore({
  storage: getSignerStorage(),
  makeId: () => Crypto.randomUUID(),
});

let loadStarted = false;

export function ensureWatchedWalletsLoaded(): Promise<void> {
  if (!loadStarted) {
    loadStarted = true;
    return watchStore.load();
  }
  return Promise.resolve();
}

export function useWatchedWallets() {
  const snapshot = useSyncExternalStore(
    watchStore.subscribe,
    watchStore.getState,
    watchStore.getState
  );

  useEffect(() => {
    void ensureWatchedWalletsLoaded();
  }, []);

  return {
    watchedWallets: snapshot.wallets,
    loaded: snapshot.loaded,
    addWatchedWallet: watchStore.add,
    removeWatchedWallet: watchStore.remove,
  };
}
