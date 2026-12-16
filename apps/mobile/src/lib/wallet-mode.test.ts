import { describe, expect, it } from 'vitest';

import { isLocalOnlyMode } from './wallet-mode';

describe('isLocalOnlyMode', () => {
  it('is always true when Privy is not configured', () => {
    expect(
      isLocalOnlyMode({
        privyConfigured: false,
        authenticated: false,
        localWalletStatus: 'idle',
        explicitLocalMode: false,
      })
    ).toBe(true);
  });

  it('does not hijack a signed-out Privy user into local mode just because a local seed is ready', () => {
    expect(
      isLocalOnlyMode({
        privyConfigured: true,
        authenticated: false,
        localWalletStatus: 'ready',
        explicitLocalMode: false,
      })
    ).toBe(false);
  });

  it('activates local mode when Privy is configured and the user explicitly opted into local mode', () => {
    expect(
      isLocalOnlyMode({
        privyConfigured: true,
        authenticated: false,
        localWalletStatus: 'ready',
        explicitLocalMode: true,
      })
    ).toBe(true);
  });

  it('returns false once the user authenticates with Privy', () => {
    expect(
      isLocalOnlyMode({
        privyConfigured: true,
        authenticated: true,
        localWalletStatus: 'ready',
        explicitLocalMode: true,
      })
    ).toBe(false);
  });
});
