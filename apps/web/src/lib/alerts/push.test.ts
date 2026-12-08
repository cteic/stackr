import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  extractSubscriptionKeys,
  subscribeToPush,
  unsubscribeFromPush,
  urlBase64ToUint8Array,
} from './push';

describe('urlBase64ToUint8Array', () => {
  it('decodes base64url (with url-safe chars, no padding) to the raw bytes', () => {
    // 'aGVsbG8_LX4' is base64url for the bytes of 'hello?-~'.
    const bytes = urlBase64ToUint8Array('aGVsbG8_LX4');
    expect(new TextDecoder().decode(bytes)).toBe('hello?-~');
  });

  it('round-trips a realistic 65-byte uncompressed P-256 public key', () => {
    const key = new Uint8Array(65).map((_, i) => (i * 7) % 256);
    let binary = '';
    for (const byte of key) {
      binary += String.fromCharCode(byte);
    }
    const base64Url = btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');

    expect([...urlBase64ToUint8Array(base64Url)]).toEqual([...key]);
  });
});

describe('extractSubscriptionKeys', () => {
  it('pulls endpoint and keys from a PushSubscription JSON shape', () => {
    const keys = extractSubscriptionKeys({
      endpoint: 'https://push.example.com/send/abc',
      expirationTime: null,
      keys: { p256dh: 'client-public-key', auth: 'auth-secret' },
    });

    expect(keys).toEqual({
      endpoint: 'https://push.example.com/send/abc',
      p256dh: 'client-public-key',
      authKey: 'auth-secret',
    });
  });

  it('rejects a subscription with missing keys instead of storing junk', () => {
    expect(() =>
      extractSubscriptionKeys({ endpoint: 'https://push.example.com/send/abc', keys: {} })
    ).toThrow('push subscription missing endpoint or keys');
  });

  it('rejects a non-object payload', () => {
    expect(() => extractSubscriptionKeys(null)).toThrow(
      'push subscription missing endpoint or keys'
    );
  });
});

describe('browser push subscription', () => {
  const ENDPOINT = 'https://push.example/endpoint';

  function fakeSubscription() {
    const subscription = {
      endpoint: ENDPOINT,
      unsubscribed: false,
      toJSON: () => ({ endpoint: ENDPOINT, keys: { p256dh: 'p256', auth: 'auth' } }),
      unsubscribe: async () => {
        subscription.unsubscribed = true;
        return true;
      },
    };
    return subscription;
  }

  function stubBrowser(options: {
    existing?: ReturnType<typeof fakeSubscription> | null;
    permission?: NotificationPermission;
  }) {
    const created = fakeSubscription();
    const subscribeCalls: unknown[] = [];
    vi.stubGlobal('PushManager', class {});
    vi.stubGlobal('Notification', {
      requestPermission: async () => options.permission ?? 'granted',
    });
    vi.stubGlobal('navigator', {
      serviceWorker: {
        ready: Promise.resolve({
          pushManager: {
            getSubscription: async () => options.existing ?? null,
            subscribe: async (request: unknown) => {
              subscribeCalls.push(request);
              return created;
            },
          },
        }),
      },
    });
    return { created, subscribeCalls };
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('creates a subscription with the VAPID key when none exists', async () => {
    const { subscribeCalls } = stubBrowser({});

    await expect(subscribeToPush('aGVsbG8')).resolves.toEqual({
      endpoint: ENDPOINT,
      p256dh: 'p256',
      authKey: 'auth',
    });
    expect(subscribeCalls).toHaveLength(1);
  });

  it('reuses an existing subscription', async () => {
    const { subscribeCalls } = stubBrowser({ existing: fakeSubscription() });

    await expect(subscribeToPush('aGVsbG8')).resolves.toMatchObject({ endpoint: ENDPOINT });
    expect(subscribeCalls).toHaveLength(0);
  });

  it('refuses when notification permission is denied', async () => {
    stubBrowser({ permission: 'denied' });

    await expect(subscribeToPush('aGVsbG8')).rejects.toThrow(
      'notification permission was not granted'
    );
  });

  it('refuses in a browser without service workers', async () => {
    vi.stubGlobal('navigator', {});

    await expect(subscribeToPush('aGVsbG8')).rejects.toThrow('does not support web push');
    await expect(unsubscribeFromPush()).resolves.toBeNull();
  });

  it('unsubscribes and returns the removed endpoint', async () => {
    const existing = fakeSubscription();
    stubBrowser({ existing });

    await expect(unsubscribeFromPush()).resolves.toBe(ENDPOINT);
    expect(existing.unsubscribed).toBe(true);
  });

  it('returns null when there is nothing to unsubscribe', async () => {
    stubBrowser({ existing: null });

    await expect(unsubscribeFromPush()).resolves.toBeNull();
  });
});
