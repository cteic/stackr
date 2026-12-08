'use client';

import '@rainbow-me/rainbowkit/styles.css';

import { WalletConnectModal } from '@/components/wallet-connect-modal';
import { WalletConnectionBridge } from '@/components/wallet-connection-bridge';
import { solanaEndpoint } from '@/lib/solana-config';
import { getSolanaWalletAdapters } from '@/lib/solana-wallet-instance';
import { wagmiConfig } from '@/lib/wagmi-config';
import { RainbowKitProvider } from '@rainbow-me/rainbowkit';
import { ConnectionProvider, WalletProvider } from '@solana/wallet-adapter-react';
import { useCallback, useMemo, useState } from 'react';
import { WagmiProvider } from 'wagmi';

/**
 * Everything that talks to a browser wallet. It renders no page content, so it
 * sits beside the page rather than around it, and can load after first paint.
 * The bridge mirrors live connections into Jotai and the dialog restores
 * Leather, Slush and Stackr Link sessions on mount, so remembered wallets
 * still reconnect on every page.
 *
 * It must render inside the app's QueryClientProvider: wagmi's hooks use the
 * nearest React Query client.
 */
export function WalletLayer() {
  // Stable fallback adapters; the provider may prefer Wallet Standard.
  // The bridge follows whichever adapter is active in the provider.
  const solanaWallets = useMemo(() => getSolanaWalletAdapters(), []);
  // Restore a remembered wallet on load. From the first explicit click, the
  // dialog owns connection attempts and awaits failures instead of racing
  // the provider's fire-and-forget auto-connect on adapter selection.
  const [restoreSolana, setRestoreSolana] = useState(true);
  const onManualSolanaConnect = useCallback(() => setRestoreSolana(false), []);

  return (
    <WagmiProvider config={wagmiConfig}>
      <RainbowKitProvider>
        <ConnectionProvider endpoint={solanaEndpoint}>
          <WalletProvider wallets={solanaWallets} autoConnect={restoreSolana}>
            <WalletConnectionBridge />
            <WalletConnectModal onManualSolanaConnect={onManualSolanaConnect} />
          </WalletProvider>
        </ConnectionProvider>
      </RainbowKitProvider>
    </WagmiProvider>
  );
}
