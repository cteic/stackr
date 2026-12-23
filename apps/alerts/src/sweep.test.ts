import type { HealthPosition } from '@stackr/models';
import { describe, expect, it, vi } from 'vitest';

import {
  claimSweepSubscriptions,
  fetchPushSubscriptions,
  type PushSubscriptionRow,
  type SweepSubscription,
} from './supabase.js';
import { buildPayload, runSweep, type SweepDeps } from './sweep.js';

const NOW = new Date('2026-07-03T12:00:00.000Z');
const USER = '11111111-1111-4111-8111-111111111111';
const SUB = '22222222-2222-4222-8222-222222222222';
const PUSH = '33333333-3333-4333-8333-333333333333';

function subscription(overrides: Partial<SweepSubscription> = {}): SweepSubscription {
  return {
    id: SUB,
    user_id: USER,
    protocol: 'zest',
    warn_threshold: 0.8,
    critical_threshold: 0.95,
    cooldown_seconds: 21600,
    last_band: 'ok',
    last_alerted_at: null,
    watched_wallets: {
      chain: 'stx',
      address: 'SP2VCQJGH7PHP2DJK7Z0V48AGBHQAW3RC31MW1NF',
      label: 'Main stack',
    },
    ...overrides,
  };
}

function pushRow(): PushSubscriptionRow {
  return {
    id: PUSH,
    user_id: USER,
    endpoint: 'https://push.example.net/send/abc',
    p256dh: 'client-key',
    auth_key: 'auth-secret',
  };
}

function position(liquidationRisk: number): HealthPosition {
  return {
    chain: 'stx',
    protocol: 'zest',
    address: 'SP2VCQJGH7PHP2DJK7Z0V48AGBHQAW3RC31MW1NF',
    collateralValueUsd: 10_000,
    debtValueUsd: 5_000,
    liquidationRisk,
    native: {},
    oracle: 'pyth',
    updatedAt: NOW.toISOString(),
  };
}

function makeDeps({
  subscriptions = [subscription()],
  ...overrides
}: Partial<SweepDeps> & {
  subscriptions?: SweepSubscription[];
} = {}): SweepDeps {
  return {
    claimSubscriptions: async () => ({ total: subscriptions.length, invalid: 0, subscriptions }),
    listPushSubscriptions: async () => ({ rows: [pushRow()], rejectedUserIds: new Set() }),
    readPosition: async () => position(0.9),
    sendPush: vi.fn(async () => ({ ok: true, gone: false })),
    saveState: vi.fn(async () => undefined),
    logEvents: vi.fn(async () => undefined),
    removePushSubscription: vi.fn(async () => undefined),
    now: () => NOW,
    ...overrides,
  };
}

describe('fetchPushSubscriptions', () => {
  it('uses at most ten of one user rows, newest first, and leaves other users alone', async () => {
    const otherUser = '44444444-4444-4444-8444-444444444444';
    const rowId = (n: number) => `33333333-3333-4333-8333-${String(n).padStart(12, '0')}`;
    const flood = Array.from({ length: 25 }, (_, n) => ({ ...pushRow(), id: rowId(n) }));
    const other = { ...pushRow(), id: rowId(99), user_id: otherUser };
    const requested: string[] = [];
    const config = {
      url: 'https://supabase.example.test',
      serviceRoleKey: 'test-key',
      fetchImpl: async (url: string) => {
        requested.push(url);
        return Response.json([...flood, other]);
      },
    };

    const { rows } = await fetchPushSubscriptions(config, [USER, otherUser]);

    expect(rows.filter((row) => row.user_id === USER).map((row) => row.id)).toEqual(
      flood.slice(0, 10).map((row) => row.id)
    );
    expect(rows.filter((row) => row.user_id === otherUser)).toEqual([other]);
    expect(requested).toHaveLength(1);
    expect(requested[0]).toContain('order=created_at.desc');
  });
});

describe('runSweep', () => {
  it('skips malformed claimed and push rows without dropping valid deliveries', async () => {
    const otherUser = '44444444-4444-4444-8444-444444444444';
    const malformed = subscription({
      id: '55555555-5555-4555-8555-555555555555',
      user_id: otherUser,
      watched_wallets: { chain: 'stx', address: '', label: null },
    });
    const config = {
      url: 'https://supabase.example.test',
      serviceRoleKey: 'test-key',
      fetchImpl: async (url: string) =>
        Response.json(
          new URL(url).pathname.endsWith('/rpc/claim_alert_sweep')
            ? { total: 4, invalid_subscriptions: 1, subscriptions: [malformed, subscription()] }
            : [{ ...pushRow(), endpoint: 'invalid endpoint' }, pushRow()]
        ),
    };
    const deps = makeDeps({
      claimSubscriptions: (max) => claimSweepSubscriptions(config, max),
      listPushSubscriptions: (userIds) => fetchPushSubscriptions(config, userIds),
    });

    const summary = await runSweep(deps);

    expect(summary).toEqual({
      subscriptions: 4,
      positionsRead: 1,
      notified: 1,
      deliveries: 1,
      failures: 2,
      skipped: 1,
    });
    expect(deps.sendPush).toHaveBeenCalledExactlyOnceWith(pushRow(), expect.anything());
    expect(deps.saveState).toHaveBeenCalledExactlyOnceWith(SUB, expect.anything());
  });

  it('rejects a malformed batch envelope before reading positions', async () => {
    const readPosition = vi.fn(async () => position(0.9));
    const deps = makeDeps({
      readPosition,
      claimSubscriptions: (max) =>
        claimSweepSubscriptions(
          {
            url: 'https://supabase.example.test',
            serviceRoleKey: 'test-key',
            fetchImpl: async () =>
              Response.json({
                total: 1,
                invalid_subscriptions: 1,
                subscriptions: [subscription()],
              }),
          },
          max
        ),
    });

    await expect(runSweep(deps)).rejects.toThrow('inconsistent claim batch counts');
    expect(readPosition).not.toHaveBeenCalled();
  });

  it('does not read a malformed Stacks address even if the RPC returns it', async () => {
    const readPosition = vi.fn(async () => position(0.9));
    const invalid = subscription({
      id: '99999999-9999-4999-8999-999999999999',
      watched_wallets: { chain: 'stx', address: 'invalid', label: null },
    });
    const deps = makeDeps({ subscriptions: [invalid, subscription()], readPosition });

    const summary = await runSweep(deps, { maxPositionReads: 1 });

    expect(readPosition).toHaveBeenCalledExactlyOnceWith(
      'zest',
      'stx',
      subscription().watched_wallets.address
    );
    expect(summary.failures).toBe(1);
    expect(summary.positionsRead).toBe(1);
    expect(summary.skipped).toBe(0);
  });

  it('escalation: sends the push, saves state, and logs a delivered event', async () => {
    const deps = makeDeps();
    const summary = await runSweep(deps);

    expect(summary).toEqual({
      subscriptions: 1,
      positionsRead: 1,
      notified: 1,
      deliveries: 1,
      failures: 0,
      skipped: 0,
    });
    expect(deps.sendPush).toHaveBeenCalledTimes(1);
    expect(deps.saveState).toHaveBeenCalledWith(SUB, {
      band: 'warn',
      alertedAt: NOW.toISOString(),
    });
    expect(deps.logEvents).toHaveBeenCalledWith([
      expect.objectContaining({
        user_id: USER,
        subscription_id: SUB,
        protocol: 'zest',
        band: 'warn',
        reason: 'escalated',
        delivered: true,
      }),
    ]);
  });

  it('does not record an alert as sent when every push delivery fails', async () => {
    const deps = makeDeps({ sendPush: vi.fn(async () => ({ ok: false, gone: false })) });
    const summary = await runSweep(deps);

    expect(summary.deliveries).toBe(0);
    expect(deps.saveState).not.toHaveBeenCalled();
    expect(deps.logEvents).toHaveBeenCalledWith([
      expect.objectContaining({ subscription_id: SUB, delivered: false }),
    ]);
  });

  it('preserves retry state for rejected endpoints and still saves state for users without endpoints', async () => {
    const noPushUser = '66666666-6666-4666-8666-666666666666';
    const noPushSub = '77777777-7777-4777-8777-777777777777';
    const config = {
      url: 'https://supabase.example.test',
      serviceRoleKey: 'test-key',
      fetchImpl: async () => Response.json([{ ...pushRow(), endpoint: 'invalid endpoint' }]),
    };
    const deps = makeDeps({
      subscriptions: [subscription(), subscription({ id: noPushSub, user_id: noPushUser })],
      listPushSubscriptions: (userIds) => fetchPushSubscriptions(config, userIds),
    });

    const summary = await runSweep(deps);

    expect(summary.failures).toBe(1);
    expect(deps.sendPush).not.toHaveBeenCalled();
    expect(deps.logEvents).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ subscription_id: SUB, delivered: false })])
    );
    expect(deps.saveState).toHaveBeenCalledExactlyOnceWith(noPushSub, {
      band: 'warn',
      alertedAt: NOW.toISOString(),
    });
  });

  it('stays silent (no push, no state write) inside the cooldown window', async () => {
    const alertedAt = new Date(NOW.getTime() - 1000).toISOString();
    const deps = makeDeps({
      subscriptions: [subscription({ last_band: 'warn', last_alerted_at: alertedAt })],
    });

    const summary = await runSweep(deps);

    expect(summary.notified).toBe(0);
    expect(deps.sendPush).not.toHaveBeenCalled();
    expect(deps.saveState).not.toHaveBeenCalled();
    expect(deps.logEvents).toHaveBeenCalledWith([]);
  });

  it('a repaid position (adapter returns null) becomes a one-time recovery notice', async () => {
    const deps = makeDeps({
      subscriptions: [subscription({ last_band: 'critical', last_alerted_at: NOW.toISOString() })],
      readPosition: async () => null,
    });

    const summary = await runSweep(deps);

    expect(summary.notified).toBe(1);
    expect(deps.saveState).toHaveBeenCalledWith(SUB, { band: 'ok', alertedAt: null });
    expect(deps.logEvents).toHaveBeenCalledWith([
      expect.objectContaining({ reason: 'recovered', band: 'ok' }),
    ]);
  });

  it('drops a push subscription the push service reports gone', async () => {
    const deps = makeDeps({
      sendPush: vi.fn(async () => ({ ok: false, gone: true })),
    });

    const summary = await runSweep(deps);

    expect(deps.removePushSubscription).toHaveBeenCalledWith(PUSH);
    expect(summary.deliveries).toBe(0);
    expect(deps.logEvents).toHaveBeenCalledWith([expect.objectContaining({ delivered: false })]);
  });

  it('an upstream read failure skips the subscription without touching state', async () => {
    const deps = makeDeps({
      readPosition: async () => {
        throw new Error('Hiro API error: 503');
      },
    });

    const summary = await runSweep(deps);

    expect(summary.failures).toBe(1);
    expect(deps.sendPush).not.toHaveBeenCalled();
    expect(deps.saveState).not.toHaveBeenCalled();
  });

  it('fetches push subscriptions once per sweep across users', async () => {
    const listPushSubscriptions = vi.fn(async () => ({
      rows: [pushRow()],
      rejectedUserIds: new Set<string>(),
    }));
    const deps = makeDeps({
      subscriptions: [subscription(), subscription({ protocol: 'granite' })],
      listPushSubscriptions,
    });

    await runSweep(deps);

    expect(listPushSubscriptions).toHaveBeenCalledTimes(1);
    expect(listPushSubscriptions).toHaveBeenCalledWith([USER]);
  });

  // #141 H2 — bound subrequests: dedup identical reads, cap reads per run.
  const SUB2 = '44444444-4444-4444-8444-444444444444';

  it('deduplicates identical positions — one read serves every subscription on it', async () => {
    const readPosition = vi.fn(async () => position(0.9));
    const deps = makeDeps({
      subscriptions: [subscription({ id: SUB }), subscription({ id: SUB2 })],
      readPosition,
    });

    const summary = await runSweep(deps);

    expect(readPosition).toHaveBeenCalledTimes(1); // shared position read once
    expect(summary.positionsRead).toBe(1);
    expect(summary.notified).toBe(2); // both subscriptions still evaluated
  });

  it('passes the read budget to the claim and reports subscriptions that were deferred', async () => {
    const claimSubscriptions = vi.fn(async () => ({
      total: 2,
      invalid: 0,
      subscriptions: [subscription()],
    }));
    const readPosition = vi.fn(async () => position(0.9));
    const deps = makeDeps({ claimSubscriptions, readPosition });

    const summary = await runSweep(deps, { maxPositionReads: 1 });

    expect(claimSubscriptions).toHaveBeenCalledWith(1);
    expect(readPosition).toHaveBeenCalledTimes(1);
    expect(summary.subscriptions).toBe(2);
    expect(summary.positionsRead).toBe(1);
    expect(summary.skipped).toBe(1);
    expect(summary.notified).toBe(1);
    expect(deps.saveState).toHaveBeenCalledTimes(1);
    expect(deps.saveState).toHaveBeenCalledWith(SUB, expect.anything());
  });

  it('a shared read failure defers every subscription on that position, no state written', async () => {
    const readPosition = vi.fn(async () => {
      throw new Error('Hiro API error: 503');
    });
    const deps = makeDeps({
      subscriptions: [subscription({ id: SUB }), subscription({ id: SUB2 })],
      readPosition,
    });

    const summary = await runSweep(deps);

    expect(readPosition).toHaveBeenCalledTimes(1); // deduped read, one call
    expect(summary.failures).toBe(2); // both subscriptions on it couldn't evaluate
    expect(deps.saveState).not.toHaveBeenCalled();
    expect(deps.sendPush).not.toHaveBeenCalled();
  });

  it('reads within the concurrency bound never exceed the configured limit', async () => {
    let inFlight = 0;
    let peak = 0;
    const readPosition = vi.fn(async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      inFlight--;
      return position(0.1);
    });
    const subs = Array.from({ length: 6 }, (_, i) =>
      subscription({
        id: `5${i}000000-0000-4000-8000-000000000000`,
        protocol: i % 2 === 0 ? 'zest' : 'granite',
        watched_wallets: {
          chain: 'stx',
          address: `SP${i}00000000000000000000000000000000000`,
          label: null,
        },
      })
    );
    const deps = makeDeps({ subscriptions: subs, readPosition });

    await runSweep(deps, { readConcurrency: 2 });

    expect(readPosition).toHaveBeenCalledTimes(6);
    expect(peak).toBeLessThanOrEqual(2);
  });
});

describe('buildPayload', () => {
  it('labels the notification with band, reason, wallet, and risk percent', () => {
    const payload = buildPayload(subscription(), 0.87, 'warn', 'escalated');
    expect(payload.title).toBe('⚠️ Liquidation risk increased');
    expect(payload.body).toBe('Main stack · zest on stx: at 87% of the liquidation threshold.');
    expect(payload.tag).toBe(`liquidation-${SUB}`);
  });

  it('falls back to a shortened address when the wallet has no label', () => {
    const noLabel = subscription();
    noLabel.watched_wallets.label = null;
    const payload = buildPayload(noLabel, 1.02, 'critical', 'escalated');
    expect(payload.title).toBe('🚨 Liquidation risk increased');
    expect(payload.body).toContain('SP2VCQ…W1NF');
    expect(payload.body).toContain('102%');
  });
});
