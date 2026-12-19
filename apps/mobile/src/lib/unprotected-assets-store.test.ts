import { describe, expect, it } from 'vitest';

import type { SecureStorage } from './contracts/signer';
import {
  createUnprotectedAssetsStore,
  LEGACY_UNPROTECTED_BTC_ASSETS_KEY,
  UNPROTECTED_BTC_ASSETS_KEY,
} from './unprotected-assets-store';

const WALLET_A = 'bc1p-wallet-a';
const WALLET_B = 'bc1p-wallet-b';
const INSCRIPTION = { id: 'ins-1', label: 'Inscription #1' };
const RUNE = { id: 'rune:840000:3@tx:0', label: 'DOG•GO•TO•THE•MOON' };

function memoryStorage(): SecureStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    get: async (key) => map.get(key) ?? null,
    set: async (key, value) => {
      map.set(key, value);
    },
    delete: async (key) => {
      map.delete(key);
    },
  };
}

describe('createUnprotectedAssetsStore', () => {
  it('persists, reloads, and toggles unprotected asset IDs without losing concurrent writes', async () => {
    const base = memoryStorage();
    const delayed: SecureStorage = {
      get: (k) => base.get(k),
      set: async (k, v) => {
        await new Promise((r) => setTimeout(r, 5));
        await base.set(k, v);
      },
      delete: (k) => base.delete(k),
    };

    const store = createUnprotectedAssetsStore({ storage: delayed });
    await store.load(WALLET_A);
    await Promise.all([
      store.unprotect(WALLET_A, [INSCRIPTION]),
      store.unprotect(WALLET_A, [RUNE]),
    ]);

    expect([...store.getState().ids]).toEqual([INSCRIPTION.id, RUNE.id]);

    const reloaded = createUnprotectedAssetsStore({ storage: base });
    await reloaded.load(WALLET_A);
    expect(reloaded.getState().assets).toEqual([INSCRIPTION, RUNE]);

    await store.reprotect(WALLET_A, [INSCRIPTION.id]);
    expect(store.getState().ids.has(INSCRIPTION.id)).toBe(false);
    expect(store.getState().ids.has(RUNE.id)).toBe(true);

    const afterReprotect = createUnprotectedAssetsStore({ storage: base });
    await afterReprotect.load(WALLET_A);
    expect(afterReprotect.getState().ids.has(INSCRIPTION.id)).toBe(false);
    expect(afterReprotect.getState().ids.has(RUNE.id)).toBe(true);
  });

  it('scopes choices to the wallet that made them', async () => {
    const storage = memoryStorage();
    const store = createUnprotectedAssetsStore({ storage });
    await store.load(WALLET_A);
    await store.unprotect(WALLET_A, [INSCRIPTION]);

    const other = createUnprotectedAssetsStore({ storage });
    await other.load(WALLET_B);
    expect(other.getState().ids.size).toBe(0);
  });

  it('clears storage and memory on clear()', async () => {
    const storage = memoryStorage();
    const store = createUnprotectedAssetsStore({ storage });
    await store.load(WALLET_A);
    await store.unprotect(WALLET_A, [INSCRIPTION]);

    await store.clear();

    expect(store.getState().ids.size).toBe(0);
    expect(storage.map.has(UNPROTECTED_BTC_ASSETS_KEY)).toBe(false);
  });

  it('drops the old device-wide list instead of applying it to a wallet', async () => {
    const storage = memoryStorage();
    storage.map.set(LEGACY_UNPROTECTED_BTC_ASSETS_KEY, JSON.stringify([INSCRIPTION.id]));
    const store = createUnprotectedAssetsStore({ storage });
    await store.load(WALLET_A);

    expect(store.getState().ids.size).toBe(0);
    expect(storage.map.has(LEGACY_UNPROTECTED_BTC_ASSETS_KEY)).toBe(false);
  });
});
