export type SignOut = () => Promise<void>;

/**
 * Signing out ends a Privy session. A local wallet has no session to end, only
 * the recovery phrase itself, so it gets no sign-out at all. Deleting the phrase
 * belongs to the Settings wipe, which warns and needs a long press.
 */
export function resolveSignOut(authenticated: boolean, endSession: SignOut): SignOut | null {
  return authenticated ? endSession : null;
}
