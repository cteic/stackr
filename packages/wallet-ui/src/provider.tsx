import type { ReactNode } from 'react';
import { TamaguiProvider } from 'tamagui';

import { config } from '../tamagui.config';

export interface WalletUiProviderProps {
  defaultTheme?: 'dark' | 'light';
  children: ReactNode;
}

/**
 * Theme & token provider wrapping Tamagui with `@stackr/wallet-ui`'s config.
 */
export function WalletUiProvider({ defaultTheme = 'dark', children }: WalletUiProviderProps) {
  return (
    <TamaguiProvider config={config} defaultTheme={defaultTheme}>
      {children}
    </TamaguiProvider>
  );
}
