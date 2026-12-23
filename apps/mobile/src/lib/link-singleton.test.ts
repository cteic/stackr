import type { WalletSignRequest } from '@stackr/wallet-link';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SignRequest } from './sign-requests';

/**
 * The composition root must put the device-auth gate in front of the signer:
 * approving a Stackr Link request on the sheet is not enough to sign.
 */

const mocks = vi.hoisted(() => ({
  authenticateAsync: vi.fn(),
  signMessage: vi.fn(),
}));

vi.mock('expo-local-authentication', () => ({ authenticateAsync: mocks.authenticateAsync }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('./local-wallet-singleton', () => ({
  getSigner: () => ({ signMessage: mocks.signMessage }),
}));
vi.mock('./link-config', () => ({ readLinkConfig: () => null }));

const CHANNEL = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

function walletRequest(id: string): WalletSignRequest {
  return { id, chain: 'stx', kind: 'message', payload: 'Sign in to Stackr' };
}

async function approve(id: string) {
  const { getLinkSignBridge } = await import('./link-singleton');
  const bridge = getLinkSignBridge();
  const delivered: SignRequest[] = [];
  const stop = bridge.transport.start((request) => delivered.push(request));
  const result = bridge.handleSessionRequest(walletRequest(id), CHANNEL);
  expect(delivered.map((request) => request.id)).toEqual([id]);
  await bridge.transport.respond({ id, approved: true });
  stop();
  return result;
}

describe('Stackr Link signing gate', () => {
  beforeEach(() => {
    mocks.authenticateAsync.mockReset();
    mocks.signMessage.mockReset();
    mocks.signMessage.mockResolvedValue({ signature: 'deadbeef', publicKey: '02aa' });
  });

  it('asks for the device passcode or biometric before it signs an approved request', async () => {
    mocks.authenticateAsync.mockImplementation(() => {
      expect(mocks.signMessage).not.toHaveBeenCalled();
      return Promise.resolve({ success: true });
    });

    await expect(approve('req-pass')).resolves.toEqual({
      status: 'approved',
      signature: 'deadbeef',
    });
    expect(mocks.authenticateAsync).toHaveBeenCalledTimes(1);
    expect(mocks.authenticateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ disableDeviceFallback: false })
    );
    expect(mocks.signMessage).toHaveBeenCalledWith('stx', 0, 'Sign in to Stackr');
  });

  it('signs nothing when the device check is cancelled', async () => {
    mocks.authenticateAsync.mockResolvedValue({ success: false, error: 'user_cancel' });

    await expect(approve('req-cancel')).resolves.toMatchObject({ status: 'rejected' });
    expect(mocks.signMessage).not.toHaveBeenCalled();
  });

  it('signs nothing on a device with no passcode set', async () => {
    mocks.authenticateAsync.mockResolvedValue({ success: false, error: 'passcode_not_set' });

    await expect(approve('req-nolock')).resolves.toEqual({
      status: 'rejected',
      reason: 'a device passcode or biometric lock is needed to sign',
    });
    expect(mocks.signMessage).not.toHaveBeenCalled();
  });
});
