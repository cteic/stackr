import type { authenticateAsync } from 'expo-local-authentication';

/**
 * Module surface of `expo-local-authentication` the gate consumes — injected
 * at the composition root so the native module never enters node-run tests.
 */
export interface LocalAuthModule {
  authenticateAsync: typeof authenticateAsync;
}

export type RevealAuthResult = 'passed' | 'failed' | 'unavailable';

/**
 * Device re-auth immediately before the phrase reveal: biometric with the OS
 * passcode fallback (`disableDeviceFallback` stays false). `unavailable`
 * means the device cannot gate at all (no hardware or nothing enrolled) —
 * the flow then requires an explicit unprotected-device acknowledgement
 * instead of silently skipping the gate.
 */
export async function authenticateForReveal(
  module: LocalAuthModule,
  platform: string,
  promptMessage = 'Unlock your recovery phrase'
): Promise<RevealAuthResult> {
  try {
    const result = await module.authenticateAsync({
      promptMessage,
      cancelLabel: 'Cancel',
      disableDeviceFallback: false,
    });

    if (result.success === true) return 'passed';

    if (
      (platform === 'ios' && result.error === 'passcode_not_set') ||
      (platform === 'android' && result.error === 'not_enrolled')
    ) {
      return 'unavailable';
    }
  } catch {
    return 'failed';
  }

  return 'failed';
}
