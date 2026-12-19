import { describe, expect, it, vi } from 'vitest';

import type { RevealAuthResult } from './device-auth';
import { restoreNeedsLossAck, runGatedRestore, type GatedRestoreParams } from './restore-gate';

const PHRASE =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

function params(overrides: Partial<GatedRestoreParams> = {}): GatedRestoreParams {
  return {
    phrase: PHRASE,
    replacesWallet: true,
    backupVerified: true,
    lossAcknowledged: false,
    deviceUnprotectedAcknowledged: false,
    authenticate: vi.fn(() => Promise.resolve<RevealAuthResult>('passed')),
    restore: vi.fn(() => Promise.resolve()),
    ...overrides,
  };
}

describe('runGatedRestore', () => {
  it('writes nothing when the device check fails', async () => {
    const restore = vi.fn(() => Promise.resolve());
    const result = await runGatedRestore(
      params({ authenticate: () => Promise.resolve('failed'), restore })
    );
    expect(result).toEqual({ status: 'auth-failed' });
    expect(restore).not.toHaveBeenCalled();
  });

  it('restores only after the device check passes', async () => {
    const calls: string[] = [];
    const result = await runGatedRestore(
      params({
        authenticate: async () => {
          calls.push('auth');
          return 'passed';
        },
        restore: async () => {
          calls.push('restore');
        },
      })
    );
    expect(result).toEqual({ status: 'restored' });
    expect(calls).toEqual(['auth', 'restore']);
  });

  it('asks for the loss acknowledgement before the system prompt when the backup is unverified', async () => {
    const authenticate = vi.fn(() => Promise.resolve<RevealAuthResult>('passed'));
    const restore = vi.fn(() => Promise.resolve());
    const result = await runGatedRestore(params({ backupVerified: false, authenticate, restore }));
    expect(result).toEqual({ status: 'needs-loss-ack' });
    expect(authenticate).not.toHaveBeenCalled();
    expect(restore).not.toHaveBeenCalled();

    const acknowledged = await runGatedRestore(
      params({ backupVerified: false, lossAcknowledged: true, authenticate, restore })
    );
    expect(acknowledged).toEqual({ status: 'restored' });
  });

  it('needs an explicit acknowledgement on a device with no lock', async () => {
    const restore = vi.fn(() => Promise.resolve());
    const unavailable = () => Promise.resolve<RevealAuthResult>('unavailable');
    expect(await runGatedRestore(params({ authenticate: unavailable, restore }))).toEqual({
      status: 'needs-device-ack',
    });
    expect(restore).not.toHaveBeenCalled();

    expect(
      await runGatedRestore(
        params({ authenticate: unavailable, restore, deviceUnprotectedAcknowledged: true })
      )
    ).toEqual({ status: 'restored' });
  });

  it('reports a failed write without throwing', async () => {
    const result = await runGatedRestore(
      params({ restore: () => Promise.reject(new Error('keystore')) })
    );
    expect(result).toEqual({ status: 'restore-failed' });
  });
});

describe('restoreNeedsLossAck', () => {
  it('applies only when an unverified phrase would be overwritten', () => {
    expect(restoreNeedsLossAck({ replacesWallet: true, backupVerified: false })).toBe(true);
    expect(restoreNeedsLossAck({ replacesWallet: true, backupVerified: true })).toBe(false);
    expect(restoreNeedsLossAck({ replacesWallet: false, backupVerified: false })).toBe(false);
  });
});
