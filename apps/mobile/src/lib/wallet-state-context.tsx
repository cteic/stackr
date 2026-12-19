import { useEmbeddedEthereumWallet, useEmbeddedSolanaWallet, usePrivy } from '@privy-io/expo';
import * as Crypto from 'expo-crypto';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { buildAccountsView, type AccountsView } from './accounts';
import { bootstrapLocalWallet, hydrateLocalWallet, useLocalWallet } from './local-wallet-singleton';
import type { LocalWalletState } from './local-wallet-store';
import { deriveOnboarding, type OnboardingView } from './onboarding';
import { resolveSignOut, withSignOutCleanup, type SignOut } from './sign-out';
import { isLocalOnlyMode } from './wallet-mode';
import { clearWatchedWallets } from './watch-singleton';

/**
 * Unified wallet state surface (ADR 0024).
 *
 * Mounts `LocalWalletStateProvider` when running in pure self-custody BIP-39
 * mode (no Privy required), or `PrivyWalletStateProvider` inside `PrivyProvider`
 * when Privy credentials are configured. Screens consume `useWalletState()`
 * identically in both modes.
 */
export interface WalletState {
  mode: 'local' | 'privy';
  onboarding: OnboardingView;
  accountsView: AccountsView;
  localWallet: LocalWalletState;
  createEthereumWallet: () => Promise<void>;
  createSolanaWallet: () => Promise<void>;
  /** Opt into pure local BIP-39 mode when Privy is configured but signed out. */
  enterLocalMode: () => Promise<void>;
  /** Null when there is no session to end: a local wallet has only its phrase. */
  logout: SignOut | null;
}

const WalletStateContext = createContext<WalletState | null>(null);

export function LocalWalletStateProvider({ children }: { children: ReactNode }) {
  const localWallet = useLocalWallet();
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    let active = true;
    void hydrateLocalWallet().finally(() => {
      if (active) setHydrated(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const accountsView = useMemo(
    () =>
      buildAccountsView(
        {
          ethereumAddress: null,
          solanaAddress: null,
          localAddresses: localWallet.addresses,
        },
        () => ({
          id: Crypto.randomUUID(),
          createdAt: new Date().toISOString(),
        })
      ),
    [localWallet.addresses]
  );

  const onboarding: OnboardingView = useMemo(
    () =>
      localWallet.status === 'ready'
        ? { phase: 'ready', nextAction: 'none' }
        : !hydrated || localWallet.status === 'preparing'
          ? { phase: 'booting', nextAction: 'none' }
          : { phase: 'signed-out', nextAction: 'none' },
    [localWallet.status, hydrated]
  );

  const value: WalletState = useMemo(
    () => ({
      mode: 'local',
      onboarding,
      accountsView,
      localWallet,
      createEthereumWallet: async () => {},
      createSolanaWallet: async () => {},
      enterLocalMode: bootstrapLocalWallet,
      logout: resolveSignOut(false, async () => {}),
    }),
    [onboarding, accountsView, localWallet]
  );

  return <WalletStateContext.Provider value={value}>{children}</WalletStateContext.Provider>;
}

export function PrivyWalletStateProvider({ children }: { children: ReactNode }) {
  const { user, isReady, logout } = usePrivy();
  const ethereum = useEmbeddedEthereumWallet();
  const solana = useEmbeddedSolanaWallet();
  const localWallet = useLocalWallet();
  const [explicitLocalMode, setExplicitLocalMode] = useState(false);

  const ethereumAddress = ethereum.wallets[0]?.address ?? null;
  const solanaAddress = solana.wallets?.[0]?.address ?? null;
  const authenticated = user !== null;
  const usingLocalOnly = isLocalOnlyMode({
    privyConfigured: true,
    authenticated,
    localWalletStatus: localWallet.status,
    explicitLocalMode,
  });

  useEffect(() => {
    if (authenticated) {
      setExplicitLocalMode(false);
      void bootstrapLocalWallet();
    }
  }, [authenticated]);

  const onboarding: OnboardingView = usingLocalOnly
    ? { phase: 'ready', nextAction: 'none' }
    : deriveOnboarding({
        configured: true,
        privyReady: isReady,
        authenticated,
        hasEthereumWallet: ethereumAddress !== null,
        hasSolanaWallet: solanaAddress !== null,
      });

  const accountsView = useMemo(
    () =>
      buildAccountsView(
        { ethereumAddress, solanaAddress, localAddresses: localWallet.addresses },
        () => ({
          id: Crypto.randomUUID(),
          createdAt: new Date().toISOString(),
        })
      ),
    [ethereumAddress, solanaAddress, localWallet.addresses]
  );

  const value: WalletState = {
    mode: usingLocalOnly ? 'local' : 'privy',
    onboarding,
    accountsView,
    localWallet,
    createEthereumWallet: async () => {
      await ethereum.create();
    },
    createSolanaWallet: async () => {
      await solana.create?.();
    },
    enterLocalMode: async () => {
      setExplicitLocalMode(true);
      await bootstrapLocalWallet();
    },
    logout: resolveSignOut(
      authenticated,
      withSignOutCleanup(async () => {
        setExplicitLocalMode(false);
        await logout();
      }, clearWatchedWallets)
    ),
  };

  return <WalletStateContext.Provider value={value}>{children}</WalletStateContext.Provider>;
}

export function useWalletState(): WalletState {
  const ctx = useContext(WalletStateContext);
  if (ctx === null) {
    throw new Error('useWalletState must be called inside WalletStateProvider');
  }
  return ctx;
}
