import type { RevealAuthResult } from './device-auth';

export type RestoreGateResult =
  | { status: 'restored' }
  | { status: 'needs-loss-ack' }
  | { status: 'needs-device-ack' }
  | { status: 'auth-failed' }
  | { status: 'restore-failed' };

export interface GatedRestoreParams {
  phrase: string;
  /** A phrase is stored on this device now and the restore will overwrite it. */
  replacesWallet: boolean;
  /** The current phrase passed the backup quiz. */
  backupVerified: boolean;
  lossAcknowledged: boolean;
  deviceUnprotectedAcknowledged: boolean;
  authenticate: () => Promise<RevealAuthResult>;
  restore: (phrase: string) => Promise<void>;
}

/** The "I will lose the current wallet" step applies only when an unbacked-up phrase would be overwritten. */
export function restoreNeedsLossAck(params: {
  replacesWallet: boolean;
  backupVerified: boolean;
}): boolean {
  return params.replacesWallet && !params.backupVerified;
}

/**
 * Overwriting the phrase is the most destructive thing the app does, so it
 * sits behind the same device check as revealing it. Order matters: the
 * loss acknowledgement comes before the system prompt, and nothing is
 * written until the device check passes (or, on a device with no lock at
 * all, the user has explicitly accepted that).
 */
export async function runGatedRestore(params: GatedRestoreParams): Promise<RestoreGateResult> {
  if (restoreNeedsLossAck(params) && !params.lossAcknowledged) {
    return { status: 'needs-loss-ack' };
  }

  const auth = await params.authenticate();
  if (auth === 'failed') return { status: 'auth-failed' };
  if (auth === 'unavailable' && !params.deviceUnprotectedAcknowledged) {
    return { status: 'needs-device-ack' };
  }

  try {
    await params.restore(params.phrase);
  } catch {
    return { status: 'restore-failed' };
  }
  return { status: 'restored' };
}
