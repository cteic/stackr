import { ChainSchema, validateAddress, type Chain, type Wallet } from '@stackr/models';
import { z } from 'zod';

import type { SecureStorage } from './contracts/signer';

/**
 * Device-local persistence for watch-only portfolio addresses on mobile.
 * Stored as non-secret JSON in the same storage adapter used for backup flags
 * so the wallet doubles as a 5-chain watch-only portfolio tracker alongside
 * its self-custody accounts.
 */
export const WATCHED_WALLETS_KEY = 'stackr.watched_wallets.v1';

const StoredWalletSchema = z.object({
  id: z.string().min(1),
  chain: ChainSchema,
  address: z.string().min(1),
  label: z.string().min(1),
  createdAt: z.string().min(1),
});

const StoredListSchema = z.array(z.unknown());

export interface WatchStore {
  getState(): { wallets: Wallet[]; loaded: boolean };
  subscribe(listener: () => void): () => void;
  load(): Promise<void>;
  add(input: { chain: Chain; address: string; label?: string }): Promise<Wallet>;
  remove(id: string): Promise<void>;
  /** Forget every watched address, in storage and in memory. */
  clear(): Promise<void>;
}

/** Thrown when the saved list exists but cannot be read; nothing is written over it. */
export class WatchListUnreadableError extends Error {
  constructor() {
    super('Your saved watch list could not be read, so nothing was changed.');
    this.name = 'WatchListUnreadableError';
  }
}

export function normalizeAddressKey(chain: Chain, address: string): string {
  // EVM/Sui hex addresses are case-insensitive; BTC/STX/SOL are case-sensitive.
  return chain === 'eth' || chain === 'sui'
    ? `${chain}:${address.toLowerCase()}`
    : `${chain}:${address}`;
}

/** True when `address` on `chain` is one of `owned`, compared the way the watch list compares. */
export function isOwnedAddress(
  owned: readonly Pick<Wallet, 'chain' | 'address'>[],
  chain: Chain,
  address: string
): boolean {
  const key = normalizeAddressKey(chain, address.trim());
  return owned.some((wallet) => normalizeAddressKey(wallet.chain, wallet.address) === key);
}

/** Watched wallets minus any address the wallet itself owns, so nothing is counted twice. */
export function excludeOwnedAddresses<T extends Pick<Wallet, 'chain' | 'address'>>(
  watched: readonly T[],
  owned: readonly Pick<Wallet, 'chain' | 'address'>[]
): T[] {
  return watched.filter((wallet) => !isOwnedAddress(owned, wallet.chain, wallet.address));
}

type ParsedWatchList = { ok: true; wallets: Wallet[]; unparsed: unknown[] } | { ok: false };

/**
 * Read each saved entry on its own: one bad entry is left out of the list
 * and the rest kept. Bad entries come back in `unparsed` so a later write
 * keeps them unchanged. Only a value that is not a JSON array at all counts
 * as unreadable.
 */
export function parseStoredWallets(raw: string | null): ParsedWatchList {
  if (raw === null || raw.trim() === '') return { ok: true, wallets: [], unparsed: [] };
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false };
  }
  const list = StoredListSchema.safeParse(json);
  if (!list.success) return { ok: false };
  const wallets: Wallet[] = [];
  const unparsed: unknown[] = [];
  for (const entry of list.data) {
    const parsed = StoredWalletSchema.safeParse(entry);
    if (parsed.success && validateAddress(parsed.data.chain, parsed.data.address).valid) {
      wallets.push(parsed.data);
    } else {
      unparsed.push(entry);
    }
  }
  return { ok: true, wallets, unparsed };
}

export function createWatchStore(deps: {
  storage: SecureStorage;
  makeId: () => string;
  now?: () => string;
}): WatchStore {
  const now = deps.now ?? (() => new Date().toISOString());
  let state: { wallets: Wallet[]; loaded: boolean } = { wallets: [], loaded: false };
  const listeners = new Set<() => void>();

  function emit(next: { wallets: Wallet[]; loaded: boolean }) {
    state = next;
    for (const listener of listeners) listener();
  }

  // False until the saved list has been read. Writing before then would replace
  // a list we never saw with whatever is in memory.
  let synced = false;
  // Saved entries this version cannot read; written back untouched.
  let unparsed: unknown[] = [];
  let queue: Promise<void> = Promise.resolve();

  function serialize<T>(work: () => Promise<T>): Promise<T> {
    const run = queue.then(work, work);
    queue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  async function read(): Promise<void> {
    const raw = await deps.storage.get(WATCHED_WALLETS_KEY);
    const parsed = parseStoredWallets(raw);
    if (!parsed.ok) {
      emit({ wallets: [], loaded: true });
      throw new WatchListUnreadableError();
    }
    synced = true;
    unparsed = parsed.unparsed;
    emit({ wallets: parsed.wallets, loaded: true });
  }

  async function persist(wallets: Wallet[]): Promise<void> {
    await deps.storage.set(WATCHED_WALLETS_KEY, JSON.stringify([...wallets, ...unparsed]));
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    load: () => serialize(() => read().catch(() => emit({ wallets: [], loaded: true }))),
    add(input): Promise<Wallet> {
      return serialize(async () => {
        const address = input.address.trim();
        const check = validateAddress(input.chain, address);
        if (!check.valid) {
          throw new Error(check.error ?? `Invalid ${input.chain.toUpperCase()} address`);
        }

        if (!synced) await read();

        const key = normalizeAddressKey(input.chain, address);
        const existing = state.wallets.find((w) => normalizeAddressKey(w.chain, w.address) === key);
        if (existing !== undefined) {
          throw new Error('This address is already in your watch list.');
        }

        const label =
          input.label !== undefined && input.label.trim() !== ''
            ? input.label.trim()
            : `${input.chain.toUpperCase()} Watch`;

        const wallet: Wallet = {
          id: deps.makeId(),
          chain: input.chain,
          address,
          label,
          createdAt: now(),
        };

        const next = [...state.wallets, wallet];
        await persist(next);
        emit({ wallets: next, loaded: true });
        return wallet;
      });
    },
    remove(id: string): Promise<void> {
      return serialize(async () => {
        if (!synced) await read();
        const next = state.wallets.filter((w) => w.id !== id);
        if (next.length === state.wallets.length) return;
        await persist(next);
        emit({ wallets: next, loaded: true });
      });
    },
    clear(): Promise<void> {
      return serialize(async () => {
        await deps.storage.delete(WATCHED_WALLETS_KEY);
        synced = true;
        unparsed = [];
        emit({ wallets: [], loaded: true });
      });
    },
  };
}
