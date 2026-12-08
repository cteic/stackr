import { validateAddress, type Chain, type HealthPosition, type Protocol } from '@stackr/models';

import { mapWithConcurrency } from './concurrency.js';
import type {
  AlertEventInsert,
  PushSubscriptionBatch,
  PushSubscriptionRow,
  SweepBatch,
  SweepSubscription,
} from './supabase.js';
import { decideNotification, riskBand, type NotifyReason } from './thresholds.js';
import type { AlertState, PushPayload, RiskBand } from './types.js';

/**
 * One sweep: for every alert subscription, re-read the position, decide via
 * the band/cooldown rules whether to notify, deliver to each of the user's
 * push subscriptions, persist the new dedupe state, and log what happened.
 * All I/O is injected so the whole orchestration is unit-testable.
 *
 * The database claims a rotating batch of positions within the read budget.
 * The worker deduplicates shared reads and limits read concurrency.
 */

export interface PushDelivery {
  ok: boolean;
  gone: boolean;
}

export interface SweepDeps {
  claimSubscriptions(maxPositions: number): Promise<SweepBatch>;
  listPushSubscriptions(userIds: string[]): Promise<PushSubscriptionBatch>;
  readPosition(protocol: Protocol, chain: Chain, address: string): Promise<HealthPosition | null>;
  sendPush(target: PushSubscriptionRow, payload: PushPayload): Promise<PushDelivery>;
  saveState(subscriptionId: string, state: AlertState): Promise<void>;
  logEvents(events: AlertEventInsert[]): Promise<void>;
  removePushSubscription(pushSubscriptionId: string): Promise<void>;
  now(): Date;
}

export interface SweepSummary {
  subscriptions: number;
  /** Unique positions actually read this invocation (the read-subrequest count). */
  positionsRead: number;
  notified: number;
  deliveries: number;
  failures: number;
  /** Subscriptions deferred past the per-invocation read budget. */
  skipped: number;
}

export interface SweepOptions {
  /**
   * Max unique positions read per invocation. Bounds subrequests against the
   * Cloudflare ceiling; the default is sized for the free tier. Deferred
   * subscriptions remain eligible on subsequent ticks.
   */
  maxPositionReads?: number;
  /** Simultaneous in-flight position reads. */
  readConcurrency?: number;
}

const DEFAULT_MAX_POSITION_READS = 20;
const DEFAULT_READ_CONCURRENCY = 8;

function positionKey(protocol: Protocol, chain: Chain, address: string): string {
  return `${protocol}\u0000${chain}\u0000${address}`;
}

type ReadOutcome = { ok: true; position: HealthPosition | null } | { ok: false };

const BAND_TITLE: Record<Exclude<NotifyReason, null>, string> = {
  escalated: 'Liquidation risk increased',
  eased: 'Risk easing, still elevated',
  recovered: 'Position back in the safe zone',
  'still-at-risk': 'Position still at risk',
};

function shortAddress(address: string): string {
  return address.length <= 12 ? address : `${address.slice(0, 6)}…${address.slice(-4)}`;
}

/** The notification body; kept plain and number-first — it lands on a lock screen. */
export function buildPayload(
  subscription: SweepSubscription,
  liquidationRisk: number,
  band: RiskBand,
  reason: Exclude<NotifyReason, null>
): PushPayload {
  const wallet = subscription.watched_wallets;
  const riskPercent = Math.round(liquidationRisk * 100);
  const name = wallet.label ?? shortAddress(wallet.address);
  return {
    title: `${band === 'critical' ? '🚨' : band === 'warn' ? '⚠️' : '✅'} ${BAND_TITLE[reason]}`,
    body: `${name} · ${subscription.protocol} on ${wallet.chain} — at ${riskPercent}% of the liquidation threshold.`,
    url: '/',
    tag: `liquidation-${subscription.id}`,
  };
}

export async function runSweep(deps: SweepDeps, options: SweepOptions = {}): Promise<SweepSummary> {
  const maxPositionReads = options.maxPositionReads ?? DEFAULT_MAX_POSITION_READS;
  const readConcurrency = options.readConcurrency ?? DEFAULT_READ_CONCURRENCY;

  const { subscriptions, total, invalid } = await deps.claimSubscriptions(maxPositionReads);
  const summary: SweepSummary = {
    subscriptions: total,
    positionsRead: 0,
    notified: 0,
    deliveries: 0,
    failures: invalid,
    skipped: total - invalid - subscriptions.length,
  };
  if (subscriptions.length === 0) {
    return summary;
  }

  const userIds = [...new Set(subscriptions.map((subscription) => subscription.user_id))];
  const { rows: pushSubscriptions, rejectedUserIds } = await deps.listPushSubscriptions(userIds);
  const pushByUser = new Map<string, PushSubscriptionRow[]>();
  for (const push of pushSubscriptions) {
    const existing = pushByUser.get(push.user_id);
    if (existing === undefined) {
      pushByUser.set(push.user_id, [push]);
    } else {
      existing.push(push);
    }
  }

  const keyForSubscription = new Map<string, string>();
  const descriptorByKey = new Map<string, { protocol: Protocol; chain: Chain; address: string }>();
  for (const subscription of subscriptions) {
    const wallet = subscription.watched_wallets;
    // The RPC filters legacy invalid addresses before claiming; keep this boundary defensive.
    if (wallet.chain === 'stx' && !validateAddress('stx', wallet.address).valid) continue;
    const key = positionKey(subscription.protocol, wallet.chain, wallet.address);
    keyForSubscription.set(subscription.id, key);
    if (!descriptorByKey.has(key)) {
      descriptorByKey.set(key, {
        protocol: subscription.protocol,
        chain: wallet.chain,
        address: wallet.address,
      });
    }
  }

  const readableKeys = [...descriptorByKey.keys()];
  summary.positionsRead = readableKeys.length;

  const outcomeByKey = new Map<string, ReadOutcome>();
  const readResults = await mapWithConcurrency(readableKeys, readConcurrency, async (key) => {
    const descriptor = descriptorByKey.get(key);
    if (descriptor === undefined) return { key, outcome: { ok: false } as ReadOutcome };
    try {
      const position = await deps.readPosition(
        descriptor.protocol,
        descriptor.chain,
        descriptor.address
      );
      return { key, outcome: { ok: true, position } as ReadOutcome };
    } catch (cause) {
      // An upstream read failing must not touch dedupe state or fail the run.
      console.error(
        `alerts: read failed for ${descriptor.protocol}/${descriptor.chain}: ${cause instanceof Error ? cause.message : 'unknown'}`
      );
      return { key, outcome: { ok: false } as ReadOutcome };
    }
  });
  for (const { key, outcome } of readResults) {
    outcomeByKey.set(key, outcome);
  }

  const events: AlertEventInsert[] = [];

  for (const subscription of subscriptions) {
    const wallet = subscription.watched_wallets;
    const key = keyForSubscription.get(subscription.id) ?? '';

    const outcome = outcomeByKey.get(key);
    if (outcome === undefined || !outcome.ok) {
      // Read failed (shared across every subscription on this position).
      summary.failures++;
      continue;
    }
    const position = outcome.position;

    // A repaid/closed position reads as risk 0 — the decision logic turns that
    // into a one-time recovery notice if we had previously alerted.
    const liquidationRisk = position?.liquidationRisk ?? 0;
    const previous: AlertState = {
      band: subscription.last_band,
      alertedAt: subscription.last_alerted_at,
    };
    const thresholds = {
      warn: subscription.warn_threshold,
      critical: subscription.critical_threshold,
    };
    const decision = decideNotification(
      previous,
      liquidationRisk,
      thresholds,
      subscription.cooldown_seconds * 1000,
      deps.now()
    );

    // A due alert that every push endpoint failed to take is not recorded as
    // sent, so the next sweep retries it instead of suppressing it for the
    // whole cooldown. Users with no push endpoints keep the old behaviour.
    let undelivered = false;

    if (decision.reason !== null) {
      summary.notified++;
      const band = riskBand(liquidationRisk, thresholds);
      const payload = buildPayload(subscription, liquidationRisk, band, decision.reason);
      let delivered = false;
      const pushes = pushByUser.get(subscription.user_id) ?? [];
      const onlyRejected = pushes.length === 0 && rejectedUserIds.has(subscription.user_id);
      if (onlyRejected) {
        summary.failures++;
      }

      for (const push of pushes) {
        try {
          const result = await deps.sendPush(push, payload);
          if (result.ok) {
            delivered = true;
            summary.deliveries++;
          } else if (result.gone) {
            await deps.removePushSubscription(push.id);
          } else {
            summary.failures++;
          }
        } catch {
          summary.failures++;
        }
      }

      events.push({
        user_id: subscription.user_id,
        subscription_id: subscription.id,
        chain: wallet.chain,
        protocol: subscription.protocol,
        address: wallet.address,
        band,
        reason: decision.reason,
        liquidation_risk: liquidationRisk,
        delivered,
      });
      undelivered = onlyRejected || (pushes.length > 0 && !delivered);
    }

    const stateChanged =
      decision.state.band !== previous.band || decision.state.alertedAt !== previous.alertedAt;
    if (stateChanged && !undelivered) {
      try {
        await deps.saveState(subscription.id, decision.state);
      } catch {
        summary.failures++;
      }
    }
  }

  try {
    await deps.logEvents(events);
  } catch {
    summary.failures++;
  }

  return summary;
}
