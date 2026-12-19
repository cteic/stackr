/**
 * What Stackr Link must forget when the wallet's keys change. A sign request
 * queued for the old key must never be approved against the new one, and the
 * paired portfolio was told the old addresses, so the session ends too: the
 * user pairs again and the new addresses are announced then.
 */
export interface LinkKeyResetDeps {
  clearQueue: () => void;
  disconnect: () => Promise<void>;
}

export function createLinkKeyReset(deps: LinkKeyResetDeps): () => Promise<void> {
  return async () => {
    // Disconnect first: it fails every pending request in the bridge, so a
    // decision on a request still on screen has nothing left to sign.
    await deps.disconnect();
    deps.clearQueue();
  };
}
