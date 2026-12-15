import { WalletSchema } from '@stackr/models';
import type { Chain, CreateWallet, Wallet } from '@stackr/models';
import { atom } from 'jotai';

import { persistedAtom } from './persisted-atom';

// Bumped to 1 when persisted-state validation landed. Earlier stores held an
// unvalidated wallet array; the migration re-validates each record so a
// malformed or tampered entry can't crash rehydration.
const PERSIST_VERSION = 1;

/**
 * The persisted blob keeps its `{ wallets: [...] }` shape rather than collapsing
 * to a bare array. Read and write have to agree on one shape, and this is the
 * one already sitting in every existing user's localStorage.
 */
interface PersistedWallets {
  wallets: Wallet[];
  demoIds?: string[];
}

function migrateWallets(persisted: unknown): PersistedWallets {
  const raw =
    persisted && typeof persisted === 'object' && 'wallets' in persisted ? persisted.wallets : [];
  const items = Array.isArray(raw) ? raw : [];
  // Re-validate each persisted wallet against the domain schema; drop any
  // record that no longer satisfies it rather than rehydrate bad state.
  const wallets = items.flatMap((item: unknown) => {
    const parsed = WalletSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
  const recorded =
    persisted && typeof persisted === 'object' && 'demoIds' in persisted
      ? persisted.demoIds
      : undefined;
  const demoIds = Array.isArray(recorded)
    ? wallets.filter(({ id }) => recorded.includes(id)).map(({ id }) => id)
    : [];
  return demoIds.length ? { wallets, demoIds } : { wallets };
}

const { valueAtom: persistedWalletsAtom, rehydrate: rehydrateWallets } =
  persistedAtom<PersistedWallets>(
    'stackr-wallets',
    PERSIST_VERSION,
    { wallets: [] },
    migrateWallets
  );

export { rehydrateWallets };

/**
 * The watch-only wallet list. Persisted, because the user typed these addresses
 * in and expects them to still be there tomorrow.
 */
export const walletsAtom = atom(
  (get) => get(persistedWalletsAtom).wallets,
  (get, set, wallets: Wallet[]) => {
    const ids = new Set(wallets.map(({ id }) => id));
    const demoIds = get(persistedWalletsAtom).demoIds?.filter((id) => ids.has(id));
    set(persistedWalletsAtom, demoIds?.length ? { wallets, demoIds } : { wallets });
  }
);

export const hasDemoWalletsAtom = atom((get) => Boolean(get(persistedWalletsAtom).demoIds?.length));

export const loadDemoWalletsAtom = atom(null, (get, set, samples: CreateWallet[]) => {
  const { wallets, demoIds = [] } = get(persistedWalletsAtom);
  const additions = samples
    .filter(
      (sample) =>
        !wallets.some(
          (wallet) =>
            wallet.chain === sample.chain &&
            wallet.address.toLowerCase() === sample.address.toLowerCase()
        )
    )
    .map((sample) => ({ ...sample, id: crypto.randomUUID(), createdAt: new Date().toISOString() }));
  if (!additions.length) return;
  set(persistedWalletsAtom, {
    wallets: [...wallets, ...additions],
    demoIds: [...demoIds, ...additions.map(({ id }) => id)],
  });
});

export const removeDemoWalletsAtom = atom(null, (get, set) => {
  const { wallets, demoIds } = get(persistedWalletsAtom);
  if (!demoIds?.length) return;
  const ids = new Set(demoIds);
  set(persistedWalletsAtom, { wallets: wallets.filter((wallet) => !ids.has(wallet.id)) });
});

type ConnectedAddresses = Partial<Record<Chain, string[]>>;

// Browser adapters and direct sessions (Stackr Link, Leather, Slush) publish
// separately. Disconnecting or switching a browser wallet must not erase a
// mobile-paired wallet's addresses for the same chain.
const directConnectedAddressesAtom = atom<ConnectedAddresses>({});
export const browserWalletAddressesAtom = atom<Pick<ConnectedAddresses, 'eth' | 'sol'>>({});

/** The combined, non-persisted view of all connected wallet addresses. */
export const connectedAddressesAtom = atom(
  (get) => {
    const direct = get(directConnectedAddressesAtom);
    const browser = get(browserWalletAddressesAtom);
    if (!browser.eth?.length && !browser.sol?.length) return direct;
    const merged = { ...direct };
    for (const chain of ['eth', 'sol'] as const) {
      const addresses = browser[chain];
      if (addresses?.length) merged[chain] = [...new Set([...addresses, ...(direct[chain] ?? [])])];
    }
    return merged;
  },
  (_get, set, addresses: ConnectedAddresses) => {
    set(directConnectedAddressesAtom, addresses);
    set(browserWalletAddressesAtom, {});
  }
);

export const addWalletAtom = atom(null, (get, set, input: CreateWallet) => {
  set(walletsAtom, [
    ...get(walletsAtom),
    {
      ...input,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    },
  ]);
});

export const removeWalletAtom = atom(null, (get, set, id: string) => {
  set(
    walletsAtom,
    get(walletsAtom).filter((w) => w.id !== id)
  );
});

export const updateLabelAtom = atom(null, (get, set, id: string, label: string) => {
  set(
    walletsAtom,
    get(walletsAtom).map((w) => (w.id === id ? { ...w, label } : w))
  );
});

export const setConnectedAddressesAtom = atom(
  null,
  (get, set, chain: Chain, addresses: string[]) => {
    set(directConnectedAddressesAtom, { ...get(directConnectedAddressesAtom), [chain]: addresses });
  }
);

export const clearConnectedAddressesAtom = atom(null, (get, set, chain: Chain) => {
  const next = { ...get(directConnectedAddressesAtom) };
  delete next[chain];
  set(directConnectedAddressesAtom, next);
});
