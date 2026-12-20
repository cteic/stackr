import type { Chain } from '@stackr/models';
import { describe, expect, it } from 'vitest';

import type { SecureStorage } from './contracts/signer';
import {
  createWatchStore,
  excludeOwnedAddresses,
  isOwnedAddress,
  WATCHED_WALLETS_KEY,
} from './watch-store';

// EIP-55 checksummed: mixed case must carry a valid checksum.
const CHECKSUMMED_ETH = '0xabCDeF0123456789AbcdEf0123456789aBCDEF01';
const BTC_ADDRESS = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const STX_ADDRESS = 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7';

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

describe('createWatchStore', () => {
  it('adds, persists, reloads, and removes validated watch-only addresses', async () => {
    const storage = memoryStorage();
    let seq = 0;
    const store = createWatchStore({
      storage,
      makeId: () => `watch-${(seq += 1)}`,
      now: () => '2026-12-15T14:00:00.000Z',
    });

    await store.load();
    expect(store.getState()).toEqual({ wallets: [], loaded: true });

    const added = await store.add({
      chain: 'btc',
      address: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
      label: 'Cold Vault',
    });
    expect(added).toMatchObject({
      id: 'watch-1',
      chain: 'btc',
      label: 'Cold Vault',
    });

    // Reload from same storage into a fresh store instance
    const reloaded = createWatchStore({ storage, makeId: () => 'watch-99' });
    await reloaded.load();
    expect(reloaded.getState().wallets).toHaveLength(1);
    expect(reloaded.getState().wallets[0]?.label).toBe('Cold Vault');

    await store.remove('watch-1');
    expect(store.getState().wallets).toEqual([]);
    const persisted = await storage.get(WATCHED_WALLETS_KEY);
    expect(persisted).toBe('[]');
  });

  it('rejects invalid addresses and duplicate entries (case-insensitive for ETH)', async () => {
    const store = createWatchStore({ storage: memoryStorage(), makeId: () => 'id-1' });
    await expect(store.add({ chain: 'btc', address: 'not-valid' })).rejects.toThrow();

    await store.add({
      chain: 'eth',
      address: CHECKSUMMED_ETH,
    });
    await expect(
      store.add({
        chain: 'eth',
        address: '0xabcdef0123456789abcdef0123456789abcdef01',
      })
    ).rejects.toThrow('already in your watch list');
  });

  it('does not overwrite a saved list it failed to read', async () => {
    const storage = memoryStorage();
    const seeded = createWatchStore({ storage, makeId: () => 'watch-1' });
    await seeded.load();
    await seeded.add({ chain: 'btc', address: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4' });

    let fail = true;
    const store = createWatchStore({
      storage: {
        ...storage,
        get: (key) => (fail ? Promise.reject(new Error('keystore busy')) : storage.get(key)),
      },
      makeId: () => 'watch-2',
    });
    await store.load();
    const next = { chain: 'stx', address: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7' } as const;
    await expect(store.add(next)).rejects.toThrow('keystore busy');

    fail = false;
    await store.add(next);
    expect(store.getState().wallets.map(({ id }) => id)).toEqual(['watch-1', 'watch-2']);
  });

  it('keeps both entries when two watch-list mutations run at the same time', async () => {
    const base = memoryStorage();
    const delayed: SecureStorage = {
      get: (key) => base.get(key),
      set: async (key, value) => {
        await new Promise((resolve) => setTimeout(resolve, 10));
        await base.set(key, value);
      },
      delete: (key) => base.delete(key),
    };

    let seq = 0;
    const store = createWatchStore({
      storage: delayed,
      makeId: () => `watch-${(seq += 1)}`,
    });
    await store.load();

    await Promise.all([
      store.add({ chain: 'btc', address: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4' }),
      store.add({ chain: 'stx', address: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7' }),
    ]);

    expect(store.getState().wallets.map((w) => w.chain)).toEqual(['btc', 'stx']);
    const persisted = await base.get(WATCHED_WALLETS_KEY);
    expect(persisted).not.toBeNull();
    expect(JSON.parse(persisted ?? '[]')).toHaveLength(2);
  });

  it('keeps the valid entries when one saved entry is bad', async () => {
    const storage = memoryStorage();
    await storage.set(
      WATCHED_WALLETS_KEY,
      JSON.stringify([
        {
          id: 'good-1',
          chain: 'btc',
          address: BTC_ADDRESS,
          label: 'Vault',
          createdAt: '2026-12-15T14:00:00.000Z',
        },
        { id: 'bad', chain: 'doge', address: 'x', label: 'Bad', createdAt: 'now' },
        {
          id: 'bad-address',
          chain: 'eth',
          address: '0xAbCdEf0123456789aBcDeF0123456789AbCdEf01',
          label: 'Bad checksum',
          createdAt: 'now',
        },
        {
          id: 'good-2',
          chain: 'stx',
          address: STX_ADDRESS,
          label: 'Stacks',
          createdAt: '2026-12-15T14:00:00.000Z',
        },
      ])
    );
    const store = createWatchStore({ storage, makeId: () => 'new' });
    await store.load();
    expect(store.getState().wallets.map((w) => w.id)).toEqual(['good-1', 'good-2']);

    await store.add({ chain: 'eth', address: CHECKSUMMED_ETH });
    const persisted: unknown = JSON.parse((await storage.get(WATCHED_WALLETS_KEY)) ?? '[]');
    // The two unreadable entries are written back unchanged, not dropped.
    expect(Array.isArray(persisted) ? persisted.length : 0).toBe(5);
    expect(JSON.stringify(persisted)).toContain('"chain":"doge"');
    expect(JSON.stringify(persisted)).toContain('Bad checksum');
  });

  it('never writes over a saved list that cannot be parsed', async () => {
    const storage = memoryStorage();
    await storage.set(WATCHED_WALLETS_KEY, '{not json');
    const store = createWatchStore({ storage, makeId: () => 'new' });
    await store.load();
    expect(store.getState()).toEqual({ wallets: [], loaded: true });

    await expect(store.add({ chain: 'btc', address: BTC_ADDRESS })).rejects.toThrow(
      'could not be read'
    );
    expect(await storage.get(WATCHED_WALLETS_KEY)).toBe('{not json');
  });

  it('clears the saved list and memory on clear()', async () => {
    const storage = memoryStorage();
    const store = createWatchStore({ storage, makeId: () => 'watch-1' });
    await store.load();
    await store.add({ chain: 'btc', address: BTC_ADDRESS });

    await store.clear();
    expect(store.getState()).toEqual({ wallets: [], loaded: true });
    expect(await storage.get(WATCHED_WALLETS_KEY)).toBeNull();
  });
});

describe('owned address checks', () => {
  const owned: { chain: Chain; address: string }[] = [
    { chain: 'eth', address: CHECKSUMMED_ETH },
    { chain: 'btc', address: BTC_ADDRESS },
  ];

  it('treats an owned ETH address in another case as owned', () => {
    expect(isOwnedAddress(owned, 'eth', CHECKSUMMED_ETH.toLowerCase())).toBe(true);
    expect(isOwnedAddress(owned, 'stx', STX_ADDRESS)).toBe(false);
  });

  it('drops watched entries the wallet already owns before totals are summed', () => {
    const watched: { id: string; chain: Chain; address: string }[] = [
      { id: 'a', chain: 'eth', address: CHECKSUMMED_ETH.toLowerCase() },
      { id: 'b', chain: 'stx', address: STX_ADDRESS },
    ];
    expect(excludeOwnedAddresses(watched, owned).map((w) => w.id)).toEqual(['b']);
  });
});
