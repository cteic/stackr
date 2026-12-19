import { z } from 'zod';

import type { SecureStorage } from './contracts/signer';

/**
 * Device-local persistence for Bitcoin asset IDs (inscriptions and runes) that
 * the user has explicitly marked as unprotected.
 *
 * Enforces Leather's MIT invariant: a coin is only spendable as plain Bitcoin
 * when EVERY inscription and rune on that coin is present in this set.
 */
export const UNPROTECTED_BTC_ASSETS_KEY = 'stackr.unprotected_btc_assets.v1';

const AssetIdListSchema = z.array(z.string().min(1));

export interface UnprotectedAssetsStore {
  getState(): { ids: ReadonlySet<string>; loaded: boolean };
  subscribe(listener: () => void): () => void;
  load(): Promise<void>;
  unprotect(assetIds: readonly string[]): Promise<void>;
  reprotect(assetIds: readonly string[]): Promise<void>;
}

function parseIds(raw: string | null): ReadonlySet<string> {
  if (raw === null || raw.trim() === '') return new Set();
  try {
    const parsed = AssetIdListSchema.safeParse(JSON.parse(raw));
    return parsed.success ? new Set(parsed.data) : new Set();
  } catch {
    return new Set();
  }
}

export function createUnprotectedAssetsStore(deps: {
  storage: SecureStorage;
}): UnprotectedAssetsStore {
  let state: { ids: ReadonlySet<string>; loaded: boolean } = { ids: new Set(), loaded: false };
  const listeners = new Set<() => void>();
  let synced = false;
  let queue: Promise<void> = Promise.resolve();

  function emit(next: { ids: ReadonlySet<string>; loaded: boolean }): void {
    state = next;
    for (const listener of listeners) listener();
  }

  function serialize<T>(work: () => Promise<T>): Promise<T> {
    const run = queue.then(work, work);
    queue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  async function read(): Promise<void> {
    const raw = await deps.storage.get(UNPROTECTED_BTC_ASSETS_KEY);
    synced = true;
    emit({ ids: parseIds(raw), loaded: true });
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    load: () => serialize(() => read().catch(() => emit({ ids: new Set(), loaded: true }))),
    unprotect(assetIds: readonly string[]): Promise<void> {
      return serialize(async () => {
        if (!synced) await read();
        const next = new Set(state.ids);
        for (const id of assetIds) {
          const trimmed = id.trim();
          if (trimmed !== '') next.add(trimmed);
        }
        await deps.storage.set(UNPROTECTED_BTC_ASSETS_KEY, JSON.stringify([...next]));
        emit({ ids: next, loaded: true });
      });
    },
    reprotect(assetIds: readonly string[]): Promise<void> {
      return serialize(async () => {
        if (!synced) await read();
        const next = new Set(state.ids);
        for (const id of assetIds) {
          next.delete(id.trim());
        }
        await deps.storage.set(UNPROTECTED_BTC_ASSETS_KEY, JSON.stringify([...next]));
        emit({ ids: next, loaded: true });
      });
    },
  };
}
