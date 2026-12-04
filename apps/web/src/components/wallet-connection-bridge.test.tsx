import {
  browserWalletAddressesAtom,
  clearConnectedAddressesAtom,
  connectedAddressesAtom,
  setConnectedAddressesAtom,
} from '@/lib/wallet-store';
import { act, cleanup, render } from '@testing-library/react';
import { getDefaultStore } from 'jotai';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { WalletConnectionBridge } from './wallet-connection-bridge';

const store = getDefaultStore();
interface WalletProviderFixture {
  wallet: { adapter: unknown } | null;
}

const provider = vi.hoisted((): WalletProviderFixture => ({ wallet: null }));
vi.mock('@solana/wallet-adapter-react', () => ({ useWallet: () => provider }));

function makePhantom() {
  const handlers = { connect: new Set<() => void>(), disconnect: new Set<() => void>() };
  let address: string | null = null;
  return {
    name: 'Phantom',
    get publicKey() {
      const current = address;
      return current ? { toBase58: () => current } : null;
    },
    connect: async () => undefined,
    disconnect: async () => undefined,
    on: (event: keyof typeof handlers, callback: () => void) => handlers[event].add(callback),
    off: (event: keyof typeof handlers, callback: () => void) => handlers[event].delete(callback),
    announce(next: string | null) {
      address = next;
      handlers[next ? 'connect' : 'disconnect'].forEach((callback) => callback());
    },
  };
}

/**
 * The bridge replaces the two `*-address-sync` components, so its guarantee is
 * the additive one: it keeps `wallet-store.connectedAddresses` in step with the
 * WalletConnectionController. On mount with nothing connected it should clear
 * the chains it owns — the same thing the old components did via `useEffect`.
 */
describe('WalletConnectionBridge', () => {
  afterEach(() => {
    cleanup();
    provider.wallet = null;
    store.set(connectedAddressesAtom, {});
  });

  it('clears the bridged chains on mount when nothing is connected', () => {
    store.set(browserWalletAddressesAtom, { eth: ['0xstale'], sol: ['SoLstale'] });

    render(<WalletConnectionBridge />);

    expect(store.get(connectedAddressesAtom).eth).toBeUndefined();
    expect(store.get(connectedAddressesAtom).sol).toBeUndefined();
  });

  it('leaves non-bridged chains (stx/btc) untouched', () => {
    store.set(setConnectedAddressesAtom, 'stx', ['SP123']);

    render(<WalletConnectionBridge />);

    expect(store.get(connectedAddressesAtom).stx).toEqual(['SP123']);
    store.set(clearConnectedAddressesAtom, 'stx');
  });

  it('mirrors the provider adapter through connect, account switch and disconnect', () => {
    const standardPhantom = makePhantom();
    provider.wallet = { adapter: standardPhantom };
    store.set(setConnectedAddressesAtom, 'sol', ['LinkedSol']);
    store.set(setConnectedAddressesAtom, 'eth', ['LinkedEth']);

    render(<WalletConnectionBridge />);

    act(() => standardPhantom.announce('FirstPhantom'));
    expect(store.get(connectedAddressesAtom).sol).toEqual(['FirstPhantom', 'LinkedSol']);
    act(() => standardPhantom.announce('SecondPhantom'));
    expect(store.get(connectedAddressesAtom).sol).toEqual(['SecondPhantom', 'LinkedSol']);
    act(() => standardPhantom.announce(null));
    expect(store.get(connectedAddressesAtom).sol).toEqual(['LinkedSol']);
    expect(store.get(connectedAddressesAtom).eth).toEqual(['LinkedEth']);
  });

  it('switches subscriptions when the provider replaces a same-name adapter', () => {
    const first = makePhantom();
    first.announce('LegacyPhantom');
    provider.wallet = { adapter: first };
    const { rerender } = render(<WalletConnectionBridge />);
    expect(store.get(connectedAddressesAtom).sol).toEqual(['LegacyPhantom']);

    const next = makePhantom();
    next.announce('StandardPhantom');
    provider.wallet = { adapter: next };
    rerender(<WalletConnectionBridge />);
    act(() => first.announce('ObsoletePhantom'));
    expect(store.get(connectedAddressesAtom).sol).toEqual(['StandardPhantom']);
  });
});
