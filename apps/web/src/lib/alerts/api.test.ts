import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';

import {
  createAlertSubscriptions,
  deleteAlertSubscription,
  deletePushSubscription,
  listAlertSubscriptions,
  savePushSubscription,
} from './api';

const WALLET_ID = '6f1c2b8e-3d4a-4f5b-9c6d-7e8f9a0b1c2d';
const SUBSCRIPTION_ID = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';

interface RecordedRequest {
  method: string;
  table: string;
  body: unknown;
}

/**
 * A real Supabase client whose HTTP layer answers from a queue, so each test
 * drives the PostgREST replies and reads back what the data layer sent.
 */
function fakeSupabase(...replies: Response[]) {
  const requests: RecordedRequest[] = [];
  const client = createClient('https://proj.supabase.co', 'anon-key', {
    auth: { persistSession: false },
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input));
        requests.push({
          method: init?.method ?? 'GET',
          table: url.pathname.split('/').at(-1) ?? '',
          body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
        });
        return replies.shift() ?? new Response(null, { status: 204 });
      },
    },
  });
  return { client, requests };
}

function postgrestError(message: string, status = 400) {
  return Response.json({ message, code: 'P0001', details: null, hint: null }, { status });
}

const subscriptionRow = {
  id: SUBSCRIPTION_ID,
  protocol: 'zest',
  warn_threshold: '1.5',
  critical_threshold: 1.2,
  cooldown_seconds: 3600,
  created_at: '2026-06-01T00:00:00Z',
  watched_wallets: { id: WALLET_ID, chain: 'stx', address: 'SP000', label: null },
};

describe('listAlertSubscriptions', () => {
  it('returns validated rows with numeric thresholds', async () => {
    const { client } = fakeSupabase(Response.json([subscriptionRow]));

    const rows = await listAlertSubscriptions(client);

    expect(rows).toEqual([{ ...subscriptionRow, warn_threshold: 1.5 }]);
  });

  it('throws with the database message when the read fails', async () => {
    const { client } = fakeSupabase(postgrestError('permission denied', 401));

    await expect(listAlertSubscriptions(client)).rejects.toThrow(
      'alerts: failed to load subscriptions'
    );
  });

  it('throws when a row fails validation', async () => {
    const { client } = fakeSupabase(Response.json([{ ...subscriptionRow, protocol: 'nope' }]));

    await expect(listAlertSubscriptions(client)).rejects.toThrow(
      'alerts: subscription rows failed validation'
    );
  });
});

describe('createAlertSubscriptions', () => {
  const input = {
    userId: 'user-1',
    chain: 'stx' as const,
    address: 'SP000',
    label: 'Main',
    protocols: ['zest' as const, 'granite' as const],
  };

  it('saves the wallet, then one subscription per protocol', async () => {
    const { client, requests } = fakeSupabase(
      Response.json({ id: WALLET_ID, chain: 'stx', address: 'SP000', label: 'Main' }),
      new Response(null, { status: 201 })
    );

    await createAlertSubscriptions(client, input);

    expect(requests.map((request) => request.table)).toEqual([
      'watched_wallets',
      'alert_subscriptions',
    ]);
    expect(requests[1]?.body).toEqual([
      { user_id: 'user-1', wallet_id: WALLET_ID, protocol: 'zest' },
      { user_id: 'user-1', wallet_id: WALLET_ID, protocol: 'granite' },
    ]);
  });

  it('throws when the wallet cannot be saved', async () => {
    const { client } = fakeSupabase(postgrestError('duplicate key'));

    await expect(createAlertSubscriptions(client, input)).rejects.toThrow(
      'alerts: failed to save wallet'
    );
  });

  it('throws when the saved wallet row fails validation', async () => {
    const { client } = fakeSupabase(Response.json({ id: 'not-a-uuid', chain: 'stx' }));

    await expect(createAlertSubscriptions(client, input)).rejects.toThrow(
      'alerts: wallet row failed validation'
    );
  });

  it('throws when the subscriptions cannot be saved', async () => {
    const { client } = fakeSupabase(
      Response.json({ id: WALLET_ID, chain: 'stx', address: 'SP000', label: 'Main' }),
      postgrestError('limit reached')
    );

    await expect(createAlertSubscriptions(client, input)).rejects.toThrow(
      'alerts: failed to save subscription'
    );
  });
});

describe('subscription and push row removal', () => {
  it('deletes a subscription', async () => {
    const { client, requests } = fakeSupabase();

    await deleteAlertSubscription(client, SUBSCRIPTION_ID);

    expect(requests).toMatchObject([{ method: 'DELETE', table: 'alert_subscriptions' }]);
  });

  it('throws when a subscription cannot be deleted', async () => {
    const { client } = fakeSupabase(postgrestError('not allowed', 403));

    await expect(deleteAlertSubscription(client, SUBSCRIPTION_ID)).rejects.toThrow(
      'alerts: failed to remove subscription'
    );
  });

  it('saves a web push subscription', async () => {
    const { client, requests } = fakeSupabase(new Response(null, { status: 201 }));

    await savePushSubscription(client, {
      userId: 'user-1',
      endpoint: 'https://push.example/abc',
      p256dh: 'key',
      authKey: 'auth',
    });

    expect(requests[0]?.body).toEqual({
      user_id: 'user-1',
      platform: 'web',
      endpoint: 'https://push.example/abc',
      p256dh: 'key',
      auth_key: 'auth',
    });
  });

  it('throws when a push subscription cannot be saved', async () => {
    const { client } = fakeSupabase(postgrestError('bad row'));

    await expect(
      savePushSubscription(client, {
        userId: 'user-1',
        endpoint: 'https://push.example/abc',
        p256dh: 'key',
        authKey: 'auth',
      })
    ).rejects.toThrow('alerts: failed to save push subscription');
  });

  it('deletes a push subscription and reports a failure', async () => {
    const ok = fakeSupabase();
    await deletePushSubscription(ok.client, 'https://push.example/abc');
    expect(ok.requests).toMatchObject([{ method: 'DELETE', table: 'push_subscriptions' }]);

    const failing = fakeSupabase(postgrestError('gone', 404));
    await expect(
      deletePushSubscription(failing.client, 'https://push.example/abc')
    ).rejects.toThrow('alerts: failed to remove push subscription');
  });
});
