'use client';

import { getSolanaWallets } from '@/lib/solana-wallet-instance';
import {
  connectStacksWallet,
  disconnectStacksWallet,
  isStacksWalletConnected,
  readStacksAddresses,
} from '@/lib/stacks-connect';
import {
  connectSuiWallet,
  disconnectSuiWallet,
  isSuiWalletAvailable,
  isSuiWalletRemembered,
  restoreSuiWallet,
  subscribeSuiWalletAvailability,
} from '@/lib/sui-connect';
import {
  browserWalletAddressesAtom,
  clearConnectedAddressesAtom,
  connectedAddressesAtom,
  setConnectedAddressesAtom,
} from '@/lib/wallet-store';
import { WalletReadyState, type WalletName } from '@solana/wallet-adapter-base';
import { useWallet } from '@solana/wallet-adapter-react';
import type { Chain } from '@stackr/models';
import { useAtomValue, useSetAtom } from 'jotai';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useConnect, useDisconnect } from 'wagmi';

import { detectInstalledWallets, INSTALL_URLS, type WalletId } from './wallet-detect';

export type { WalletId } from './wallet-detect';

export interface WalletConnection {
  id: WalletId;
  name: string;
  /** Chains this wallet contributes to the portfolio. */
  chains: Chain[];
  connected: boolean;
  /** Whether the wallet's browser extension has injected a provider. */
  installed: boolean;
  /** Where to install the extension when it is missing. */
  installUrl: string;
  connect: () => void | Promise<void>;
  disconnect: () => void | Promise<void>;
}

/**
 * Single source of truth for connecting/disconnecting every supported wallet
 * and reading its connected state. The unified connect modal and the header
 * status indicators both consume this — there is no per-wallet button.
 *
 * Connected state is read from `wallet-store.connectedAddresses`, which the
 * ETH/SOL sync components keep in step with wagmi and the Solana adapter.
 * Leather and Slush have no adapter-level provider, so this hook owns both
 * writing their addresses into the store and restoring them after a refresh.
 */
export function useWalletConnections(onManualSolanaConnect: () => void): WalletConnection[] {
  const { connectors, connectAsync } = useConnect();
  const { disconnect: disconnectEvm } = useDisconnect();
  const solana = useWallet();
  const setConnectedAddresses = useSetAtom(setConnectedAddressesAtom);
  const clearConnectedAddresses = useSetAtom(clearConnectedAddressesAtom);
  const connectedAddresses = useAtomValue(connectedAddressesAtom);
  const browserAddresses = useAtomValue(browserWalletAddressesAtom);

  // --- Detect installed extensions (client-only) ---
  const [installed, setInstalled] = useState<Record<WalletId, boolean>>({
    metamask: false,
    phantom: false,
    solflare: false,
    leather: false,
    slush: false,
  });
  useEffect(() => {
    // Slush isn't window-detectable: it announces itself through the Wallet
    // Standard registry, possibly after mount, so keep listening for it.
    setInstalled({ ...detectInstalledWallets(window), slush: isSuiWalletAvailable() });
    return subscribeSuiWalletAvailability((available) =>
      setInstalled((prev) => ({ ...prev, slush: available }))
    );
  }, []);

  // --- Leather: restore a persisted session on mount ---
  useEffect(() => {
    if (!isStacksWalletConnected()) return;
    const addrs = readStacksAddresses();
    if (!addrs) return;
    setConnectedAddresses('stx', [addrs.stx]);
    setConnectedAddresses('btc', [addrs.btc]);
  }, [setConnectedAddresses]);

  // --- Slush: restore a remembered session once the wallet has registered ---
  const slushInstalled = installed.slush;
  useEffect(() => {
    if (!slushInstalled || !isSuiWalletRemembered()) return;
    let cancelled = false;
    void restoreSuiWallet().then((addrs) => {
      if (cancelled || !addrs) return;
      setConnectedAddresses('sui', addrs);
    });
    return () => {
      cancelled = true;
    };
  }, [slushInstalled, setConnectedAddresses]);

  // Keep the click pending while the provider switches its selected adapter.
  // WalletLayer disables the provider's automatic path for manual attempts,
  // so only one connection runs and its result reaches the connect modal.
  const solanaSelectionRef = useRef<{
    name: WalletName;
    resolve: () => void;
    reject: (error: unknown) => void;
    timer: ReturnType<typeof setTimeout> | null;
  } | null>(null);
  const {
    select,
    connect: solConnect,
    wallet: solWallet,
    connected: solConnected,
    connecting: solConnecting,
    disconnecting: solDisconnecting,
  } = solana;
  useEffect(() => {
    const selection = solanaSelectionRef.current;
    if (!selection) return;
    if (solWallet?.adapter.name !== selection.name) {
      // The requested adapter was selected, but it changed while we waited.
      if (selection.timer === null) {
        solanaSelectionRef.current = null;
        selection.reject(new Error('Wallet selection interrupted.'));
      }
      return;
    }
    // A selected adapter no longer needs a deadline. An existing extension
    // request can remain pending while the user decides whether to approve.
    if (selection.timer !== null) {
      clearTimeout(selection.timer);
      selection.timer = null;
    }
    if (solConnecting || solDisconnecting) return;
    solanaSelectionRef.current = null;
    // The adapter's own state is current even if React is still publishing
    // the previous wallet's connected flag.
    if (solWallet.adapter.connected) {
      selection.resolve();
    } else {
      // Let the provider's effects subscribe to the new adapter before an
      // already-authorised extension can synchronously emit "connect".
      void Promise.resolve().then(solConnect).then(selection.resolve, selection.reject);
    }
  }, [solWallet, solConnecting, solDisconnecting, solConnect]);

  useEffect(
    () => () => {
      const selection = solanaSelectionRef.current;
      if (!selection) return;
      solanaSelectionRef.current = null;
      if (selection.timer !== null) clearTimeout(selection.timer);
      selection.reject(new Error('Wallet selection interrupted.'));
    },
    []
  );

  const connectMetaMask = useCallback(async () => {
    const connector = connectors.find((c) => c.name === 'MetaMask') ?? connectors[0];
    if (!connector) return;
    await connectAsync({ connector });
  }, [connectors, connectAsync]);

  const connectSolana = useCallback(
    async (name: WalletName) => {
      onManualSolanaConnect();
      if (solanaSelectionRef.current) {
        throw new Error('Already waiting for a wallet selection.');
      }
      if (solWallet?.adapter.name === name && !solConnecting && !solDisconnecting) {
        await solConnect();
        return;
      }

      await new Promise<void>((resolve, reject) => {
        // Bound provider selection, not the time the user has to approve in
        // their extension. If selection stalls the modal can offer a retry.
        if (solWallet?.adapter.name === name) {
          solanaSelectionRef.current = { name, resolve, reject, timer: null };
          return;
        }
        const timer = setTimeout(() => {
          solanaSelectionRef.current = null;
          reject(new Error('Wallet selection timed out.'));
        }, 5000);
        solanaSelectionRef.current = { name, resolve, reject, timer };
        try {
          select(name);
        } catch (error) {
          solanaSelectionRef.current = null;
          clearTimeout(timer);
          reject(error);
        }
      });
    },
    [onManualSolanaConnect, select, solWallet, solConnecting, solDisconnecting, solConnect]
  );

  const connectLeather = useCallback(async () => {
    const addrs = await connectStacksWallet();
    if (!addrs) return;
    setConnectedAddresses('stx', [addrs.stx]);
    setConnectedAddresses('btc', [addrs.btc]);
  }, [setConnectedAddresses]);

  const disconnectLeather = useCallback(() => {
    disconnectStacksWallet();
    clearConnectedAddresses('stx');
    clearConnectedAddresses('btc');
  }, [clearConnectedAddresses]);

  const connectSlush = useCallback(async () => {
    const addrs = await connectSuiWallet();
    if (!addrs) return;
    setConnectedAddresses('sui', addrs);
  }, [setConnectedAddresses]);

  const disconnectSlush = useCallback(() => {
    disconnectSuiWallet();
    clearConnectedAddresses('sui');
  }, [clearConnectedAddresses]);

  const has = (chain: Chain) => (connectedAddresses[chain]?.length ?? 0) > 0;

  return [
    {
      id: 'metamask',
      name: 'MetaMask',
      chains: ['eth'],
      connected: Boolean(browserAddresses.eth?.length),
      installed: installed.metamask,
      installUrl: INSTALL_URLS.metamask,
      connect: connectMetaMask,
      disconnect: () => disconnectEvm(),
    },
    // One row per Solana wallet. `connected` is read from the active adapter
    // rather than from `has('sol')`, so only the wallet actually holding the
    // session offers Disconnect — two rows cannot both claim the connection.
    ...getSolanaWallets().map<WalletConnection>((entry) => ({
      id: entry.id,
      name: entry.label,
      chains: ['sol'],
      connected:
        solConnected &&
        solWallet?.adapter.name === entry.name &&
        Boolean(browserAddresses.sol?.length),
      installed:
        installed[entry.id] ||
        solana.wallets.some(
          (wallet) =>
            wallet.adapter.name === entry.name && wallet.readyState === WalletReadyState.Installed
        ),
      installUrl: INSTALL_URLS[entry.id],
      connect: () => connectSolana(entry.name),
      disconnect: () => solana.disconnect(),
    })),
    {
      id: 'leather',
      name: 'Leather',
      chains: ['stx', 'btc'],
      connected: has('stx'),
      installed: installed.leather,
      installUrl: INSTALL_URLS.leather,
      connect: connectLeather,
      disconnect: disconnectLeather,
    },
    {
      id: 'slush',
      name: 'Slush',
      chains: ['sui'],
      connected: has('sui'),
      installed: installed.slush,
      installUrl: INSTALL_URLS.slush,
      connect: connectSlush,
      disconnect: disconnectSlush,
    },
  ];
}
