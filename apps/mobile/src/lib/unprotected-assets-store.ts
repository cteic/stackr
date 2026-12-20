import { z } from 'zod';

import type { SecureStorage } from './contracts/signer';

/**
 * Device-local persistence for Bitcoin asset IDs (inscriptions and runes) that
 * the user has explicitly marked as unprotected.
 *
 * Enforces Leather's MIT invariant: a coin is only spendable as plain Bitcoin
 * when EVERY inscription and rune on that coin is present in this set.
 */
export const UNPROTECTED_BTC_ASSETS_KEY = 'stackr.unprotected_btc_assets.v2';

/** The first format held device-wide IDs with no wallet attached; it is dropped, never read. */
export const LEGACY_UNPROTECTED_BTC_ASSETS_KEY = 'stackr.unprotected_btc_assets.v1';

export interface UnprotectedAsset {
  id: string;
  label: string;
}

export interface UnprotectedAssetsState {
  /** The wallet (its BTC address) the choices belong to; null until loaded. */
  wallet: string | null;
  assets: readonly UnprotectedAsset[];
  ids: ReadonlySet<string>;
  loaded: boolean;
}

const StoredSchema = z.object({
  wallet: z.string().min(1),
  assets: z.array(z.object({ id: z.string().min(1), label: z.string() })),
});

export interface UnprotectedAssetsStore {
  getState(): UnprotectedAssetsState;
  subscribe(listener: () => void): () => void;
  load(wallet: string): Promise<void>;
  unprotect(wallet: string, assets: readonly UnprotectedAsset[]): Promise<void>;
  reprotect(wallet: string, assetIds: readonly string[]): Promise<void>;
  /** Forget every choice, for the wipe and restore paths. */
  clear(): Promise<void>;
}

const EMPTY: UnprotectedAssetsState = { wallet: null, assets: [], ids: new Set(), loaded: false };

function toState(wallet: string, assets: readonly UnprotectedAsset[]): UnprotectedAssetsState {
  return { wallet, assets, ids: new Set(assets.map((asset) => asset.id)), loaded: true };
}

function parseAssets(raw: string | null, wallet: string): UnprotectedAsset[] {
  if (raw === null || raw.trim() === '') return [];
  try {
    const parsed = StoredSchema.safeParse(JSON.parse(raw));
    if (!parsed.success || parsed.data.wallet !== wallet) return [];
    return parsed.data.assets;
  } catch {
    return [];
  }
}

export function createUnprotectedAssetsStore(deps: {
  storage: SecureStorage;
}): UnprotectedAssetsStore {
  let state: UnprotectedAssetsState = EMPTY;
  const listeners = new Set<() => void>();
  let queue: Promise<void> = Promise.resolve();

  function emit(next: UnprotectedAssetsState): void {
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

  async function read(wallet: string): Promise<readonly UnprotectedAsset[]> {
    await deps.storage.delete(LEGACY_UNPROTECTED_BTC_ASSETS_KEY);
    const assets = parseAssets(await deps.storage.get(UNPROTECTED_BTC_ASSETS_KEY), wallet);
    emit(toState(wallet, assets));
    return assets;
  }

  function current(wallet: string): Promise<readonly UnprotectedAsset[]> {
    if (state.loaded && state.wallet === wallet) return Promise.resolve(state.assets);
    return read(wallet);
  }

  async function write(wallet: string, assets: readonly UnprotectedAsset[]): Promise<void> {
    await deps.storage.set(UNPROTECTED_BTC_ASSETS_KEY, JSON.stringify({ wallet, assets }));
    emit(toState(wallet, assets));
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    load: (wallet) =>
      serialize(async () => {
        await read(wallet).catch(() => emit(toState(wallet, [])));
      }),
    unprotect(wallet, assets): Promise<void> {
      return serialize(async () => {
        const next = [...(await current(wallet))];
        for (const asset of assets) {
          const id = asset.id.trim();
          if (id !== '' && !next.some((entry) => entry.id === id)) {
            next.push({ id, label: asset.label });
          }
        }
        await write(wallet, next);
      });
    },
    reprotect(wallet, assetIds): Promise<void> {
      return serialize(async () => {
        const drop = new Set(assetIds.map((id) => id.trim()));
        const existing = await current(wallet);
        await write(
          wallet,
          existing.filter((asset) => !drop.has(asset.id))
        );
      });
    },
    clear(): Promise<void> {
      return serialize(async () => {
        await Promise.all([
          deps.storage.delete(UNPROTECTED_BTC_ASSETS_KEY),
          deps.storage.delete(LEGACY_UNPROTECTED_BTC_ASSETS_KEY),
        ]);
        emit(EMPTY);
      });
    },
  };
}
