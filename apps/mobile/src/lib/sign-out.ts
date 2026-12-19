export type SignOut = () => Promise<void>;

/**
 * Signing out ends a Privy session. A local wallet has no session to end, only
 * the recovery phrase itself, so it gets no sign-out at all. Deleting the phrase
 * belongs to the Settings wipe, which warns and needs a long press.
 */
export function resolveSignOut(authenticated: boolean, endSession: SignOut): SignOut | null {
  return authenticated ? endSession : null;
}

/**
 * End the session, then forget what belonged to it on this device, even when
 * ending the session fails. The watch list is the user's own data, so the
 * next person to sign in on this phone must not see it.
 */
export function withSignOutCleanup(endSession: SignOut, cleanup: () => Promise<void>): SignOut {
  return async () => {
    try {
      await endSession();
    } finally {
      await cleanup();
    }
  };
}
