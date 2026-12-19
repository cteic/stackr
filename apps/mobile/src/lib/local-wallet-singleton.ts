import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';

import { clearBackupStatus } from './backup-status';
import {
  createSigner,
  generateMnemonic,
  type SecureStorage,
  type Signer,
} from './contracts/signer';
import { createLocalWalletStore, type LocalWalletState } from './local-wallet-store';
import { createExpoSecureStorage } from './secure-storage';

/**
 * One signer, one hardware-backed storage, one local-wallet store for the
 * app — the composition root where the native module meets the pure logic.
 */
const storage = createExpoSecureStorage(SecureStore);
const signer = createSigner(storage);
const store = createLocalWalletStore({ signer, generate: generateMnemonic });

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
