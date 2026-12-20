import { describe, expect, it, vi } from 'vitest';

import { resolveSignOut, withSignOutCleanup } from './sign-out';

describe('resolveSignOut', () => {
  it('offers no sign-out for a local wallet, so one tap cannot delete the phrase', () => {
    expect(resolveSignOut(false, vi.fn())).toBeNull();
  });

  it('ends the session when one exists', () => {
    const endSession = vi.fn(() => Promise.resolve());
    expect(resolveSignOut(true, endSession)).toBe(endSession);
  });
});

describe('withSignOutCleanup', () => {
  it('clears device data after the session ends', async () => {
    const calls: string[] = [];
    const signOut = withSignOutCleanup(
      async () => {
        calls.push('end-session');
      },
      async () => {
        calls.push('clear-watch-list');
      }
    );
    await signOut();
    expect(calls).toEqual(['end-session', 'clear-watch-list']);
  });

  it('still clears device data when ending the session fails', async () => {
    const cleanup = vi.fn(() => Promise.resolve());
    const signOut = withSignOutCleanup(() => Promise.reject(new Error('offline')), cleanup);
    await expect(signOut()).rejects.toThrow('offline');
    expect(cleanup).toHaveBeenCalledTimes(1);
  });
});
