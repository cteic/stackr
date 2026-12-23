import { ChainSchema, ProtocolSchema } from '@stackr/models';
import { z } from 'zod';

import type { AlertState, RiskBand } from './types.js';
import { RiskBandSchema } from './types.js';
import { MAX_PUSH_SUBSCRIPTIONS_PER_USER } from './webpush/endpoint.js';

/**
 * Service-role access to the Supabase REST interface. The service-role key
 * bypasses RLS, so this module is deliberately tiny and explicit: queries and
 * writes the sweep needs, every response schema-validated, every row id
 * checked as a UUID before it is interpolated into a filter.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const WalletJoinSchema = z.object({
  chain: ChainSchema,
  address: z.string().min(1),
  label: z.string().nullable(),
});

export const SweepSubscriptionSchema = z.object({
  id: z.string().regex(UUID_RE),
  user_id: z.string().regex(UUID_RE),
  protocol: ProtocolSchema,
  warn_threshold: z.coerce.number(),
  critical_threshold: z.coerce.number(),
  cooldown_seconds: z.number().int(),
  last_band: RiskBandSchema,
  last_alerted_at: z.string().nullable(),
  watched_wallets: WalletJoinSchema,
});

export type SweepSubscription = z.infer<typeof SweepSubscriptionSchema>;

export const PushSubscriptionRowSchema = z.object({
  id: z.string().regex(UUID_RE),
  user_id: z.string().regex(UUID_RE),
  endpoint: z.string().url(),
  p256dh: z.string().min(1),
  auth_key: z.string().min(1),
});

export type PushSubscriptionRow = z.infer<typeof PushSubscriptionRowSchema>;

export interface AlertEventInsert {
  user_id: string;
  subscription_id: string;
  chain: string;
  protocol: string;
  address: string;
  band: RiskBand;
  reason: string;
  liquidation_risk: number;
  delivered: boolean;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface SupabaseServiceConfig {
  url: string;
  serviceRoleKey: string;
  fetchImpl?: FetchLike;
}

function headers(config: SupabaseServiceConfig): Record<string, string> {
  return {
    apikey: config.serviceRoleKey,
    authorization: `Bearer ${config.serviceRoleKey}`,
    'content-type': 'application/json',
  };
}

async function request(
  config: SupabaseServiceConfig,
  method: string,
  path: string,
  body?: unknown,
  prefer?: string
): Promise<unknown> {
  const fetchImpl = config.fetchImpl ?? fetch;
  const response = await fetchImpl(`${config.url}/rest/v1/${path}`, {
    method,
    headers: prefer === undefined ? headers(config) : { ...headers(config), prefer },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  // Status only — never echo a response body that could carry row data into logs.
  if (!response.ok) {
    throw new Error(`alerts: supabase ${method} ${path.split('?')[0]} failed (${response.status})`);
  }
  if (response.status === 204 || prefer === 'return=minimal') {
    return null;
  }
  return response.json();
}

function assertUuid(value: string, label: string): void {
  if (!UUID_RE.test(value)) {
    throw new Error(`alerts: ${label} is not a UUID`);
  }
}

function parseRows<T>(
  data: unknown,
  schema: z.ZodType<T>,
  table: string,
  onRejected?: (row: unknown) => void
): T[] {
  if (!Array.isArray(data)) {
    throw new Error(`alerts: expected an array from ${table}`);
  }

  // Rows from different users share a response. One invalid row must not stop the sweep.
  const rows: T[] = [];
  for (const row of data) {
    const parsed = schema.safeParse(row);
    if (parsed.success) {
      rows.push(parsed.data);
    } else {
      onRejected?.(row);
    }
  }
  const invalid = data.length - rows.length;
  if (invalid > 0) {
    console.warn(`alerts: skipped ${invalid} invalid rows from ${table}`);
  }
  return rows;
}

const SweepBatchSchema = z.object({
  total: z.number().int().nonnegative(),
  invalid_subscriptions: z.number().int().nonnegative(),
  subscriptions: z.array(z.unknown()),
});

export interface SweepBatch {
  total: number;
  invalid: number;
  subscriptions: SweepSubscription[];
}

export async function claimSweepSubscriptions(
  config: SupabaseServiceConfig,
  maxPositions: number
): Promise<SweepBatch> {
  const data = await request(config, 'POST', 'rpc/claim_alert_sweep', {
    max_positions: maxPositions,
  });
  const batch = SweepBatchSchema.parse(data);
  if (batch.invalid_subscriptions + batch.subscriptions.length > batch.total) {
    throw new Error('alerts: inconsistent claim batch counts');
  }
  const subscriptions = parseRows(
    batch.subscriptions,
    SweepSubscriptionSchema,
    'claim_alert_sweep'
  );
  return {
    total: batch.total,
    invalid: batch.invalid_subscriptions + batch.subscriptions.length - subscriptions.length,
    subscriptions,
  };
}

export interface PushSubscriptionBatch {
  rows: PushSubscriptionRow[];
  rejectedUserIds: ReadonlySet<string>;
}

const PushSubscriptionOwnerSchema = PushSubscriptionRowSchema.pick({ user_id: true });

export async function fetchPushSubscriptions(
  config: SupabaseServiceConfig,
  userIds: string[]
): Promise<PushSubscriptionBatch> {
  const rejectedUserIds = new Set<string>();
  if (userIds.length === 0) {
    return { rows: [], rejectedUserIds };
  }
  userIds.forEach((id) => assertUuid(id, 'user id'));
  const filter = `user_id=in.(${userIds.join(',')})`;
  const data = await request(
    config,
    'GET',
    `push_subscriptions?select=id,user_id,endpoint,p256dh,auth_key&platform=eq.web&${filter}&order=created_at.desc`
  );
  const parsed = parseRows(data, PushSubscriptionRowSchema, 'push_subscriptions', (row) => {
    const owner = PushSubscriptionOwnerSchema.safeParse(row);
    if (owner.success) {
      rejectedUserIds.add(owner.data.user_id);
    }
  });
  // One user's rows cannot take more than their share of a sweep's deliveries:
  // the newest few are used and the rest are left alone.
  const perUser = new Map<string, number>();
  const rows = parsed.filter((row) => {
    const used = perUser.get(row.user_id) ?? 0;
    perUser.set(row.user_id, used + 1);
    return used < MAX_PUSH_SUBSCRIPTIONS_PER_USER;
  });
  return { rows, rejectedUserIds };
}

export async function saveSubscriptionState(
  config: SupabaseServiceConfig,
  subscriptionId: string,
  state: AlertState
): Promise<void> {
  assertUuid(subscriptionId, 'subscription id');
  await request(
    config,
    'PATCH',
    `alert_subscriptions?id=eq.${subscriptionId}`,
    { last_band: state.band, last_alerted_at: state.alertedAt },
    'return=minimal'
  );
}

export async function insertAlertEvents(
  config: SupabaseServiceConfig,
  events: AlertEventInsert[]
): Promise<void> {
  if (events.length === 0) {
    return;
  }
  await request(config, 'POST', 'alert_events', events, 'return=minimal');
}

export async function deletePushSubscription(
  config: SupabaseServiceConfig,
  pushSubscriptionId: string
): Promise<void> {
  assertUuid(pushSubscriptionId, 'push subscription id');
  await request(
    config,
    'DELETE',
    `push_subscriptions?id=eq.${pushSubscriptionId}`,
    undefined,
    'return=minimal'
  );
}
