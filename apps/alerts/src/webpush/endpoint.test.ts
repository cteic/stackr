import { describe, expect, it } from 'vitest';

import { isAllowedPushEndpoint } from './endpoint.js';

describe('isAllowedPushEndpoint', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc:def',
    'https://updates.push.services.mozilla.com/wpush/v2/gAAAA',
    'https://wns2-db5p.notify.windows.com/w/?token=abc',
    'https://web.push.apple.com/QGuQyavXutnMH',
  ])('allows a browser push service: %s', (endpoint) => {
    expect(isAllowedPushEndpoint(endpoint)).toBe(true);
  });

  it.each([
    ['plain http', 'http://fcm.googleapis.com/fcm/send/abc'],
    ['another host', 'https://push.example.net/send/abc'],
    ['an internal address', 'https://169.254.169.254/latest/meta-data'],
    ['localhost', 'https://localhost/hook'],
    ['a look-alike suffix', 'https://fcm.googleapis.com.evil.example/fcm/send/abc'],
    ['a look-alike prefix', 'https://evilfcm.googleapis.com/fcm/send/abc'],
    ['the host in the userinfo', 'https://fcm.googleapis.com@evil.example/send'],
    ['credentials', 'https://user:pass@fcm.googleapis.com/fcm/send/abc'],
    ['a port', 'https://fcm.googleapis.com:8443/fcm/send/abc'],
    ['another scheme', 'ftp://fcm.googleapis.com/fcm/send/abc'],
    ['not a URL', 'fcm.googleapis.com/fcm/send/abc'],
    ['an empty string', ''],
  ])('refuses %s', (_label, endpoint) => {
    expect(isAllowedPushEndpoint(endpoint)).toBe(false);
  });
});
