'use client';

import { getSolanaWallets } from '@/lib/solana-wallet-instance';
import { wagmiConfig } from '@/lib/wagmi-config';
import { createEvmWalletAdapter } from '@/lib/wallet-adapters/evm-wallet-adapter';
import { createSolanaWalletAdapter } from '@/lib/wallet-adapters/solana-wallet-adapter';
import { browserWalletAddressesAtom } from '@/lib/wallet-store';
import { useWallet } from '@solana/wallet-adapter-react';
import {
  Messenger,
  selectAccountsByChain,
  WalletConnectionController,
  type WalletConnectionControllerActions,
  type WalletConnectionControllerEvents,
  type WalletConnectionControllerMessenger,
  type WalletConnectionControllerState,
} from '@stackr/controllers';
import { useSetAtom } from 'jotai';
import { useEffect } from 'react';

/**
 * Collapses `connected-address-sync.tsx` + `connected-solana-address-sync.tsx`
 * into a single controller-backed bridge. A WalletConnectionController owns the
 * EVM and Solana connection state (the two chains those components mirrored),
 * and this bridge mirrors that state into `wallet-store.connectedAddresses` so
 * every existing consumer keeps working unchanged — purely additive.
 *
 * Stacks/Leather is intentionally NOT bridged here: it already has its own
 * session-restore-and-mirror path in `use-wallet-connections.ts`, and routing it
 * through the controller too would double-write its addresses. The Stacks
 * adapter still exists and is exercised in /labs; folding the Leather path into
 * the controller is left as follow-up (ADR 0015).
 *
 * The controller is built inside the effect (client-only), so wagmi's
 * `watchAccount` and the Solana adapter's listeners are never registered during
 * a server render, and both are torn down on unmount.
 */
export function WalletConnectionBridge() {
  const setBrowserAddresses = useSetAtom(browserWalletAddressesAtom);
  const { wallet } = useWallet();
  const activeAdapter = wallet?.adapter;
  const activeWalletId = getSolanaWallets().find((entry) => entry.name === activeAdapter?.name)?.id;

  useEffect(() => {
    const messenger = new Messenger<
      WalletConnectionControllerActions,
      WalletConnectionControllerEvents
    >();
    const controller = new WalletConnectionController({
      messenger: messenger.getRestricted<WalletConnectionControllerMessenger>(),
      adapters: [
        createEvmWalletAdapter(wagmiConfig),
        // WalletProvider can substitute a Wallet Standard adapter for a
        // same-name legacy adapter. Listen to the one actually in use.
        ...(activeAdapter && activeWalletId
          ? [createSolanaWalletAdapter(activeAdapter, `solana:${activeWalletId}`)]
          : []),
      ],
    });

    function mirror(state: WalletConnectionControllerState) {
      const eth = selectAccountsByChain(state, 'eth').map((account) => account.address);
      const sol = selectAccountsByChain(state, 'sol').map((account) => account.address);
      setBrowserAddresses({
        ...(eth.length ? { eth } : {}),
        ...(sol.length ? { sol } : {}),
      });
    }

    const unsubscribe = messenger.subscribe('WalletConnectionController:stateChange', mirror);
    // Capture connections that were already live before mount (wagmi reconnect,
    // Solana autoConnect) — the equivalent of the old sync components' effect.
    controller.syncFromAdapters();
    mirror(controller.state);

    return () => {
      unsubscribe();
      controller.destroy();
      setBrowserAddresses({});
    };
  }, [activeAdapter, activeWalletId, setBrowserAddresses]);

  return null;
}
