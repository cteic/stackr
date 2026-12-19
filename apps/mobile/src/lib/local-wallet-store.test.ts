import { describe, expect, it, vi } from 'vitest';

import { createSigner, generateMnemonic, type SecureStorage } from './contracts/signer';
import { createLocalWalletStore } from './local-wallet-store';

function memoryStorage(): SecureStorage {
  const store = new Map<string, string>();
  return {
    get: (key) => Promise.resolve(store.get(key) ?? null),
    set: (key, value) => {
      store.set(key, value);
      return Promise.resolve();
    },
    delete: (key) => {
      store.delete(key);
      return Promise.resolve();
    },
  };
}

describe('createLocalWalletStore', () => {
  it('bootstraps: silent seed + one address per local chain, no user interaction', async () => {
    const generate = vi.fn(generateMnemonic);
    const store = createLocalWalletStore({ signer: createSigner(memoryStorage()), generate });

    expect(store.getState().status).toBe('idle');
    await store.bootstrap();

    const state = store.getState();
    expect(state.status).toBe('ready');
    expect(state.seedResult).toBe('created');
    expect(generate).toHaveBeenCalledTimes(1);
    expect(state.addresses.btc).toMatch(/^bc1p/); // taproot
    expect(state.addresses.stx).toMatch(/^SP/);
    expect(state.addresses.sui).toMatch(/^0x/);
  });

  it('reports existing (not created) for a returning device', async () => {
    const storage = memoryStorage();
    const signer = createSigner(storage);
    await signer.initialize(generateMnemonic());

    const store = createLocalWalletStore({ signer, generate: generateMnemonic });
    await store.bootstrap();
    expect(store.getState().seedResult).toBe('existing');
  });

  it('shares one in-flight run across concurrent bootstraps and never re-runs when ready', async () => {
    const generate = vi.fn(generateMnemonic);
    const store = createLocalWalletStore({ signer: createSigner(memoryStorage()), generate });

    await Promise.all([store.bootstrap(), store.bootstrap(), store.bootstrap()]);
    await store.bootstrap(); // post-ready call

    expect(generate).toHaveBeenCalledTimes(1);
    expect(store.getState().status).toBe('ready');
  });

  it('surfaces failure as error state and allows a retry', async () => {
    const generate = vi.fn(generateMnemonic);
    let fail = true;
    const storage = memoryStorage();
    const failingStorage: SecureStorage = {
      ...storage,
      set: (key, value) => {
        if (fail) return Promise.reject(new Error('keystore busy'));
        return storage.set(key, value);
      },
    };
    const store = createLocalWalletStore({ signer: createSigner(failingStorage), generate });

    await expect(store.bootstrap()).rejects.toThrow('keystore busy');
    expect(store.getState().status).toBe('error');

    fail = false;
    await store.bootstrap();
    expect(store.getState().status).toBe('ready');
  });

  it('notifies subscribers on every transition', async () => {
    const store = createLocalWalletStore({
      signer: createSigner(memoryStorage()),
      generate: generateMnemonic,
    });
    const seen: string[] = [];
    store.subscribe(() => seen.push(store.getState().status));
    await store.bootstrap();
    expect(seen).toEqual(['preparing', 'ready']);
  });

  it('restores a mnemonic, replaces derived BTC/STX/SUI addresses, and marks seedResult existing', async () => {
    const originalMnemonic =
      'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
    const restoredMnemonic =
      'legal winner thank year wave sausage worth useful legal winner thank yellow';

    const storage = memoryStorage();
    const signer = createSigner(storage);
    const store = createLocalWalletStore({
      signer,
      generate: () => originalMnemonic,
    });

    await store.bootstrap();
    const before = store.getState();
    expect(before.status).toBe('ready');
    expect(before.seedResult).toBe('created');

    // Also verify normalization (mixed case + extra whitespace/newlines) during restore.
    const messyRestored = `  LEGAL  winner\nthank\tyear wave sausage worth useful legal winner thank   YELLOW  `;
    await store.restore(messyRestored);

    const after = store.getState();
    expect(after.status).toBe('ready');
    expect(after.seedResult).toBe('existing');
    expect(after.addresses.btc).toMatch(/^bc1p/);
    expect(after.addresses.stx).toMatch(/^SP/);
    expect(after.addresses.sui).toMatch(/^0x/);
    expect(after.addresses.btc).not.toBe(before.addresses.btc);
    expect(after.addresses.stx).not.toBe(before.addresses.stx);
    expect(after.addresses.sui).not.toBe(before.addresses.sui);
    expect(await signer.revealMnemonic()).toBe(restoredMnemonic);
  });

  it('rejects an invalid phrase without wiping the existing seed or changing derived addresses', async () => {
    const originalMnemonic =
      'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
    const storage = memoryStorage();
    const deleteSpy = vi.spyOn(storage, 'delete');
    const signer = createSigner(storage);
    const store = createLocalWalletStore({
      signer,
      generate: () => originalMnemonic,
    });

    await store.bootstrap();
    const before = store.getState();

    // Wrong word count
    await expect(store.restore('not enough words')).rejects.toThrow(/Expected 12/);
    // Invalid checksum (12 valid words with bad checksum)
    await expect(
      store.restore(
        'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon'
      )
    ).rejects.toThrow(/not valid/i);

    expect(deleteSpy).not.toHaveBeenCalled();
    expect(store.getState()).toEqual(before);
    expect(await signer.revealMnemonic()).toBe(originalMnemonic);
  });

  it('restores directly from idle state without running bootstrap first', async () => {
    const restoredMnemonic =
      'legal winner thank year wave sausage worth useful legal winner thank yellow';
    const generate = vi.fn(generateMnemonic);
    const signer = createSigner(memoryStorage());
    const store = createLocalWalletStore({ signer, generate });

    await store.restore(restoredMnemonic);

    const state = store.getState();
    expect(state.status).toBe('ready');
    expect(state.seedResult).toBe('existing');
    expect(state.addresses.btc).toMatch(/^bc1p/);
    expect(state.addresses.stx).toMatch(/^SP/);
    expect(state.addresses.sui).toMatch(/^0x/);
    expect(generate).not.toHaveBeenCalled();
    expect(await signer.revealMnemonic()).toBe(restoredMnemonic);
  });

  it('keeps the old seed, and hides its addresses, when the replacement write fails', async () => {
    const originalMnemonic =
      'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
    const storage = memoryStorage();
    let fail = false;
    const signer = createSigner({
      ...storage,
      set: (key, value) =>
        fail ? Promise.reject(new Error('keystore busy')) : storage.set(key, value),
    });
    const generate = vi.fn(() => originalMnemonic);
    const store = createLocalWalletStore({ signer, generate });
    await store.bootstrap();
    const before = store.getState().addresses;

    fail = true;
    await expect(
      store.restore('legal winner thank year wave sausage worth useful legal winner thank yellow')
    ).rejects.toThrow('keystore busy');
    expect(await signer.revealMnemonic()).toBe(originalMnemonic);
    expect(store.getState().status).toBe('error');
    expect(store.getState().addresses.btc).toBeNull();

    fail = false;
    await store.bootstrap();
    expect(store.getState().addresses).toEqual(before);
    expect(generate).toHaveBeenCalledTimes(1);
  });
});
