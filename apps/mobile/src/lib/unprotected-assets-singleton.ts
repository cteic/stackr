import { useEffect, useSyncExternalStore } from 'react';

import { getSignerStorage, onLocalKeysChanging } from './local-wallet-singleton';
import { createUnprotectedAssetsStore, type UnprotectedAsset } from './unprotected-assets-store';

const store = createUnprotectedAssetsStore({ storage: getSignerStorage() });

onLocalKeysChanging(() => store.clear());

const NO_IDS: ReadonlySet<string> = new Set();

/** Unprotect choices for one wallet, keyed by its BTC address. */
export function useUnprotectedBtcAssets(wallet: string | null) {
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const current = wallet !== null && state.loaded && state.wallet === wallet;

  useEffect(() => {
    if (wallet !== null && !current) {
      void store.load(wallet);
    }
  }, [wallet, current]);

  return {
    unprotectedAssetIds: current ? state.ids : NO_IDS,
    unprotectedAssets: current ? state.assets : [],
    loaded: current,
    unprotectAssets: (assets: readonly UnprotectedAsset[]) =>
      wallet === null ? Promise.resolve() : store.unprotect(wallet, assets),
    reprotectAssets: (assetIds: readonly string[]) =>
      wallet === null ? Promise.resolve() : store.reprotect(wallet, assetIds),
  };
}
