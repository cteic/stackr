import type { LocalAuthenticationError } from 'expo-local-authentication';
import { describe, expect, it, vi } from 'vitest';

import { authenticateForReveal, type LocalAuthModule } from './device-auth';

describe('authenticateForReveal', () => {
  it.each(['ios', 'android'])(
    'allows the OS to authenticate by passcode on %s',
    async (platform) => {
      const authenticateAsync = vi.fn<LocalAuthModule['authenticateAsync']>().mockResolvedValue({
        success: true,
      });

      expect(await authenticateForReveal({ authenticateAsync }, platform)).toBe('passed');
      expect(authenticateAsync).toHaveBeenCalledWith(
        expect.objectContaining({ disableDeviceFallback: false })
      );
    }
  );

  it.each<[string, LocalAuthenticationError]>([
    ['ios', 'passcode_not_set'],
    ['android', 'not_enrolled'],
  ])('reports unavailable for an explicitly unsecured %s device', async (platform, error) => {
    const authenticateAsync = vi.fn<LocalAuthModule['authenticateAsync']>().mockResolvedValue({
      success: false,
      error,
    });

    expect(await authenticateForReveal({ authenticateAsync }, platform)).toBe('unavailable');
  });

  it.each<[string, LocalAuthenticationError]>([
    ['ios', 'not_enrolled'],
    ['ios', 'user_cancel'],
    ['ios', 'invalid_context'],
    ['android', 'not_available'],
    ['android', 'lockout'],
    ['web', 'not_enrolled'],
  ])('fails closed on %s when the prompt reports %s', async (platform, error) => {
    const authenticateAsync = vi.fn<LocalAuthModule['authenticateAsync']>().mockResolvedValue({
      success: false,
      error,
    });

    expect(await authenticateForReveal({ authenticateAsync }, platform)).toBe('failed');
  });

  it('fails closed when the native module rejects', async () => {
    const authenticateAsync = vi
      .fn<LocalAuthModule['authenticateAsync']>()
      .mockRejectedValue(new Error('native module failed'));

    expect(await authenticateForReveal({ authenticateAsync }, 'ios')).toBe('failed');
  });
});
