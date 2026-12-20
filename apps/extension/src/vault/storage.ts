import type { ChromeStorageArea } from '../chrome-types.js';
import type { EncryptedVault } from './crypto.js';

export const VAULT_LOCAL_KEY = 'stackr.vault.v1';

let pendingSave: Promise<unknown> = Promise.resolve();

/**
 * Store the vault for a newly created or imported wallet. Anything already under
 * the key, even a record this version cannot parse, may be the only copy of a
 * recovery phrase, so setup refuses to write over it. Saves run one at a time, so
 * two overlapping setups cannot both find the slot empty.
 */
export function saveNewVault(storage: ChromeStorageArea, vault: EncryptedVault): Promise<void> {
  const save = pendingSave.then(() => writeIfEmpty(storage, vault));
  pendingSave = save.catch(() => undefined);
  return save;
}

async function writeIfEmpty(storage: ChromeStorageArea, vault: EncryptedVault): Promise<void> {
  const stored = await storage.get(VAULT_LOCAL_KEY);
  if (stored[VAULT_LOCAL_KEY] !== undefined) {
    throw new Error('A wallet already exists on this browser. Unlock it instead.');
  }
  await storage.set({ [VAULT_LOCAL_KEY]: vault });
}
