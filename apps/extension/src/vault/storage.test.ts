import { describe, expect, it } from 'vitest';

import type { ChromeStorageArea } from '../chrome-types.js';
import { encryptVault } from './crypto.js';
import { saveNewVault, VAULT_LOCAL_KEY } from './storage.js';

function memoryArea(initial: Record<string, unknown> = {}) {
  const data = { ...initial };
  const area: ChromeStorageArea = {
    get: () => Promise.resolve({ ...data }),
    set: (items) => {
      Object.assign(data, items);
      return Promise.resolve();
    },
    remove: () => Promise.resolve(),
  };
  return { area, data };
}

describe('saveNewVault', () => {
  it('stores the first vault and refuses to replace it', async () => {
    const { area, data } = memoryArea();
    const first = await encryptVault('first phrase', 'password-1', 1);
    await saveNewVault(area, first);
    const second = await encryptVault('second phrase', 'password-2', 1);
    await expect(saveNewVault(area, second)).rejects.toThrow('already exists');
    expect(data[VAULT_LOCAL_KEY]).toEqual(first);
  });

  it('refuses to replace a record it cannot read', async () => {
    const { area, data } = memoryArea({ [VAULT_LOCAL_KEY]: { version: 99 } });
    const vault = await encryptVault('phrase', 'password-1', 1);
    await expect(saveNewVault(area, vault)).rejects.toThrow('already exists');
    expect(data[VAULT_LOCAL_KEY]).toEqual({ version: 99 });
  });

  it('keeps the first of two overlapping saves', async () => {
    const { area, data } = memoryArea();
    const first = await encryptVault('first phrase', 'password-1', 1);
    const second = await encryptVault('second phrase', 'password-2', 1);
    const results = await Promise.allSettled([
      saveNewVault(area, first),
      saveNewVault(area, second),
    ]);
    expect(results.map(({ status }) => status)).toEqual(['fulfilled', 'rejected']);
    expect(data[VAULT_LOCAL_KEY]).toEqual(first);
  });
});
