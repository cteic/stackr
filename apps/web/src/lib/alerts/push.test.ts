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

  interface FakeSubscription {
    endpoint: string;
    toJSON: () => unknown;
    unsubscribe: () => Promise<boolean>;
  }

  function stubBrowser(options: {
    existingEndpoint?: string;
    permission?: NotificationPermission;
  }) {
    let current: FakeSubscription | null = null;

    function register(endpoint: string): FakeSubscription {
      current = {
        endpoint,
        toJSON: () => ({ endpoint, keys: { p256dh: 'p256', auth: 'auth' } }),
        unsubscribe: async () => {
          current = null;
          return true;
        },
      };
      return current;
    }

    if (options.existingEndpoint) register(options.existingEndpoint);

    const pushManager = {
      getSubscription: async () => current,
      subscribe: async () => register(ENDPOINT),
    };
    vi.stubGlobal('PushManager', class {});
    vi.stubGlobal('Notification', {
      requestPermission: async () => options.permission ?? 'granted',
    });
    vi.stubGlobal('navigator', { serviceWorker: { ready: Promise.resolve({ pushManager }) } });
    return pushManager;
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('creates a subscription with the VAPID key when none exists', async () => {
    const pushManager = stubBrowser({});

    await expect(subscribeToPush('aGVsbG8')).resolves.toEqual({
      endpoint: ENDPOINT,
      p256dh: 'p256',
      authKey: 'auth',
    });
    await expect(pushManager.getSubscription()).resolves.toMatchObject({ endpoint: ENDPOINT });
  });

  it('reuses an existing subscription', async () => {
    const existingEndpoint = 'https://push.example/existing';
    const pushManager = stubBrowser({ existingEndpoint });

    await expect(subscribeToPush('aGVsbG8')).resolves.toMatchObject({
      endpoint: existingEndpoint,
    });
    await expect(pushManager.getSubscription()).resolves.toMatchObject({
      endpoint: existingEndpoint,
    });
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
    const pushManager = stubBrowser({ existingEndpoint: ENDPOINT });

    await expect(unsubscribeFromPush()).resolves.toBe(ENDPOINT);
    await expect(pushManager.getSubscription()).resolves.toBeNull();
  });

  it('returns null when there is nothing to unsubscribe', async () => {
    stubBrowser({});

    await expect(unsubscribeFromPush()).resolves.toBeNull();
  });
});
