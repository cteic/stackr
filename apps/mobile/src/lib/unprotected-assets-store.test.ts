import { describe, expect, it } from 'vitest';

import type { SecureStorage } from './contracts/signer';
import { createUnprotectedAssetsStore } from './unprotected-assets-store';

function memoryStorage(): SecureStorage {
  const map = new Map<string, string>();
  return {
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
    await store.load();
    await Promise.all([store.unprotect(['ins-1']), store.unprotect(['rune:840000:3@tx:0'])]);

    expect([...store.getState().ids]).toEqual(['ins-1', 'rune:840000:3@tx:0']);

    const reloaded = createUnprotectedAssetsStore({ storage: base });
    await reloaded.load();
    expect(reloaded.getState().ids.has('ins-1')).toBe(true);
    expect(reloaded.getState().ids.has('rune:840000:3@tx:0')).toBe(true);

    await store.reprotect(['ins-1']);
    expect(store.getState().ids.has('ins-1')).toBe(false);
    expect(store.getState().ids.has('rune:840000:3@tx:0')).toBe(true);

    const afterReprotect = createUnprotectedAssetsStore({ storage: base });
    await afterReprotect.load();
    expect(afterReprotect.getState().ids.has('ins-1')).toBe(false);
    expect(afterReprotect.getState().ids.has('rune:840000:3@tx:0')).toBe(true);
  });
});
