export type WalletPlatform = 'web' | 'ios' | 'android';

interface GlobalWithProcess {
  process?: {
    env?: {
      EXPO_OS?: string;
    };
  };
}

export function detectWalletPlatform(isWebRuntime: boolean): WalletPlatform {
  const expoOs = (globalThis as GlobalWithProcess).process?.env?.EXPO_OS;
  if (expoOs === 'android') return 'android';
  if (expoOs === 'ios') return 'ios';
  if (isWebRuntime || expoOs === 'web') return 'web';
  return 'ios';
}

/**
 * Platform-aware font families matching `@cteic/ui-tamagui`'s strategy: CSS
 * stacks on web, built-in system faces on iOS and Android so native builds
 * never silently drop weights on an unloaded custom font.
 */
export function resolvePlatformFontFamilies(platform: WalletPlatform): {
  body: string;
  mono: string;
} {
  if (platform === 'web') {
    return {
      body: "'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
      mono: "'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
    };
  }
  if (platform === 'android') {
    return { body: 'sans-serif', mono: 'monospace' };
  }
  return { body: 'System', mono: 'Menlo' };
}
