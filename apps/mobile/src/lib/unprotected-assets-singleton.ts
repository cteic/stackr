import { useEffect, useSyncExternalStore } from 'react';

import { getSignerStorage } from './local-wallet-singleton';
import { createUnprotectedAssetsStore } from './unprotected-assets-store';

const store = createUnprotectedAssetsStore({ storage: getSignerStorage() });

export function useUnprotectedBtcAssets() {
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);

  useEffect(() => {
    if (!state.loaded) {
      void store.load();
    }
  }, [state.loaded]);

  return {
    unprotectedAssetIds: state.ids,
    loaded: state.loaded,
    unprotectAssets: (assetIds: readonly string[]) => store.unprotect(assetIds),
    reprotectAssets: (assetIds: readonly string[]) => store.reprotect(assetIds),
  };
}
