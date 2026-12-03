import type { authenticateAsync } from 'expo-local-authentication';

/** Injected so Node tests do not load the native module. */
export interface LocalAuthModule {
  authenticateAsync: typeof authenticateAsync;
}

export type RevealAuthResult = 'passed' | 'failed' | 'unavailable';

/** Ask the OS to authenticate the device owner, with passcode fallback. */
export async function authenticateForReveal(
  module: LocalAuthModule,
  platform: string,
): Promise<RevealAuthResult> {
  try {
    const result = await module.authenticateAsync({
      promptMessage: 'Unlock your recovery phrase',
      cancelLabel: 'Cancel',
      disableDeviceFallback: false,
    });

    if (result.success === true) return 'passed';

    // Expo reports these only for a missing passcode on iOS or an unsecured
    // keyguard on Android. Other errors must not open the warning path.
    if (
      (platform === 'ios' && result.error === 'passcode_not_set') ||
      (platform === 'android' && result.error === 'not_enrolled')
    ) {
      return 'unavailable';
    }
  } catch {
    // Native bridge errors are authentication failures too.
  }

  return 'failed';
}
