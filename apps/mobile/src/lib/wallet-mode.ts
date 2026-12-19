import type { LocalWalletStatus } from './local-wallet-store';

export interface WalletModeInputs {
  privyConfigured: boolean;
  authenticated: boolean;
  localWalletStatus: LocalWalletStatus;
  explicitLocalMode: boolean;
}

/**
 * Pure mode resolver for `WalletStateProvider`.
 *
 * When Privy is configured, a leftover local seed from an earlier Privy
 * session must not silently hijack a signed-out user back into local mode:
 * local-only mode activates only when Privy is not configured or the user
 * explicitly chose local mode while signed out.
 */
export function isLocalOnlyMode(inputs: WalletModeInputs): boolean {
  if (!inputs.privyConfigured) return true;
  if (inputs.authenticated) return false;
  return inputs.explicitLocalMode && inputs.localWalletStatus === 'ready';
}
