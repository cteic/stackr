import { describe, expect, it, vi } from 'vitest';

import { base64UrlEncode } from '../base64url.js';
import { sendWebPush, type PushTarget } from './send.js';

const NOW = new Date('2026-07-03T12:00:00Z');

/** The subscription keys of the RFC 8291 Appendix A example. */
const KEYS = {
  p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  authKey: 'BTBZMqHH6r4Tts7J_aSIgg',
};

async function generateVapid() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
  ]);
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  if (typeof jwk.d !== 'string') {
    throw new Error('test: exported JWK missing private scalar');
  }
  return {
    publicKey: base64UrlEncode(publicRaw),
    privateKey: jwk.d,
    subject: 'mailto:ops@stackr.ie',
  };
}

function target(endpoint: string): PushTarget {
  return { endpoint, ...KEYS };
}

describe('sendWebPush', () => {
  it('delivers to a browser push service', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 201 }));
    const result = await sendWebPush(
      target('https://fcm.googleapis.com/fcm/send/abc'),
      '{"title":"t"}',
      await generateVapid(),
      NOW,
      fetchImpl
    );

    expect(result).toEqual({ ok: true, status: 201, gone: false });
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(
      'https://fcm.googleapis.com/fcm/send/abc',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it.each([
    'https://attacker.example/collect',
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://169.254.169.254/latest/meta-data',
    'https://fcm.googleapis.com.attacker.example/fcm/send/abc',
  ])('makes no request to an endpoint that is not a push service: %s', async (endpoint) => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 201 }));
    const result = await sendWebPush(
      target(endpoint),
      '{"title":"t"}',
      await generateVapid(),
      NOW,
      fetchImpl
    );

    expect(fetchImpl).not.toHaveBeenCalled();
    // Not `gone`: the row is left for its owner, it is just never delivered to.
    expect(result).toEqual({ ok: false, status: 0, gone: false });
  });
});
