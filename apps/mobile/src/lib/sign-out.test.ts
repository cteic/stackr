import { describe, expect, it, vi } from 'vitest';

import { resolveSignOut } from './sign-out';

describe('resolveSignOut', () => {
  it('offers no sign-out for a local wallet, so one tap cannot delete the phrase', () => {
    expect(resolveSignOut(false, vi.fn())).toBeNull();
  });

  it('ends the session when one exists', () => {
    const endSession = vi.fn(() => Promise.resolve());
    expect(resolveSignOut(true, endSession)).toBe(endSession);
  });
});
