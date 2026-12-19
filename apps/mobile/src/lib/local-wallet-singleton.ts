import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';

import { clearBackupStatus } from './backup-status';
import {
  createSigner,
  generateMnemonic,
  type SecureStorage,
  type Signer,
} from './contracts/signer';
import {
  createLocalWalletStore,
  type KeysChangeReason,
  type LocalWalletState,
} from './local-wallet-store';
import { createExpoSecureStorage } from './secure-storage';
import { UNCERTAIN_PAYMENTS_KEY } from './uncertain-payments';
import {
  LEGACY_UNPROTECTED_BTC_ASSETS_KEY,
  UNPROTECTED_BTC_ASSETS_KEY,
} from './unprotected-assets-store';
import { WATCHED_WALLETS_KEY } from './watch-store';

/**
 * One signer, one hardware-backed storage, one local-wallet store for the
 * app — the composition root where the native module meets the pure logic.
 */
const storage = createExpoSecureStorage(SecureStore);
const signer = createSigner(storage);

type KeysChangingListener = (reason: KeysChangeReason) => Promise<void> | void;
const keysChangingListeners = new Set<KeysChangingListener>();

/**
 * Register work that must run before the keys are replaced or wiped. Modules
 * that hold state tied to the current keys (link session, sign queue,
 * per-wallet stores) register here, which avoids an import cycle back into
 * this module.
 */
export function onLocalKeysChanging(listener: KeysChangingListener): () => void {
  keysChangingListeners.add(listener);
  return () => {
    keysChangingListeners.delete(listener);
  };
}

async function handleKeysChanging(reason: KeysChangeReason): Promise<void> {
  // Delete straight from storage as well, so the data goes even when the
  // screen that owns its store was never opened this launch.
  const keys = [
    UNPROTECTED_BTC_ASSETS_KEY,
    LEGACY_UNPROTECTED_BTC_ASSETS_KEY,
    UNCERTAIN_PAYMENTS_KEY,
  ];
  if (reason === 'wipe') keys.push(WATCHED_WALLETS_KEY);
  await Promise.all(keys.map((key) => storage.delete(key)));
  await Promise.all([...keysChangingListeners].map((listener) => listener(reason)));
}

const store = createLocalWalletStore({
  signer,
  generate: generateMnemonic,
  onKeysChanging: handleKeysChanging,
});

export function getSigner(): Signer {
  return signer;
}

/** Also holds the device-local backup flags (non-secret, same keystore). */
export function getSignerStorage(): SecureStorage {
  return storage;
}

/** Errors are kept in store state ('error'); a later call retries. */
export function bootstrapLocalWallet(): Promise<void> {
  return store.bootstrap().catch(() => {});
}

/** Hydrate an existing local seed on startup without generating a new one. */
export function hydrateLocalWallet(): Promise<boolean> {
  return store.hydrate().catch(() => false);
}

/**
 * Replace the local recovery phrase with a user-supplied BIP-39 mnemonic and
 * re-derive accounts. Rejects on invalid input without wiping the current seed.
 */
export function restoreLocalWallet(mnemonic: string): Promise<void> {
  return store.restore(mnemonic);
}

/** Wipe the stored BIP-39 recovery phrase, and its backup flags, from secure storage. */
export async function wipeLocalWallet(): Promise<void> {
  await clearBackupStatus(storage);
  await store.wipe();
}

export function useLocalWallet(): LocalWalletState {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}
