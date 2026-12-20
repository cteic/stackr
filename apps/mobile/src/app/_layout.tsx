// Polyfills the auth stack expects — order matters, keep these first.
import 'fast-text-encoding';
import 'react-native-get-random-values';
import '@ethersproject/shims';

import { Buffer } from 'buffer';
import { readPrivyConfig } from '@/lib/privy-config';
import { applySolanaRpcConfig } from '@/lib/solana-rpc-config';
import { LocalWalletStateProvider, PrivyWalletStateProvider } from '@/lib/wallet-state-context';
import { PrivyProvider } from '@privy-io/expo';
import { terminalDark, WalletUiProvider } from '@stackr/wallet-ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

Object.assign(globalThis, { Buffer });
applySolanaRpcConfig();

function AppShell() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: terminalDark.background },
      }}
    />
  );
}

export default function RootLayout() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 30_000, refetchOnWindowFocus: true, retry: 2 },
        },
      })
  );
  const privyConfig = readPrivyConfig();

  return (
    <SafeAreaProvider>
      <WalletUiProvider defaultTheme="dark">
        <QueryClientProvider client={queryClient}>
          <StatusBar style="light" />
          {privyConfig === null ? (
            // Pure local BIP-39 mode (ADR 0024): zero email/Privy dependency required.
            <LocalWalletStateProvider>
              <AppShell />
            </LocalWalletStateProvider>
          ) : (
            <PrivyProvider appId={privyConfig.appId} clientId={privyConfig.clientId}>
              <PrivyWalletStateProvider>
                <AppShell />
              </PrivyWalletStateProvider>
            </PrivyProvider>
          )}
        </QueryClientProvider>
      </WalletUiProvider>
    </SafeAreaProvider>
  );
}
