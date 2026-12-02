import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';

const snapshot = {
  version: 1,
  network: 'regtest',
  observedAt: '2026-12-02T21:00:00.000Z',
  omitted: 0,
  truncated: false,
  records: [],
};
function request(url = 'http://127.0.0.1:18760/api/payment-activity', site = 'same-origin') {
  return new Request(url, { headers: { 'sec-fetch-site': site, host: new URL(url).host } });
}
beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'development');
  vi.stubEnv('STACKR_LNGET_ENABLED', '1');
  vi.stubEnv('STACKR_LNGET_VIEWER_ORIGIN', 'http://127.0.0.1:18760');
  vi.stubEnv('STACKR_LNGET_COLLECTOR_URL', 'http://127.0.0.1:18761');
  vi.stubEnv('STACKR_LNGET_COLLECTOR_TOKEN', 'a'.repeat(64));
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(snapshot)),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('local payment activity proxy', () => {
  it('forwards only a validated snapshot and keeps the capability server-side', async () => {
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(snapshot);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(fetch).toHaveBeenCalledWith(
      new URL('http://127.0.0.1:18761/activity'),
      expect.objectContaining({
        headers: { Authorization: 'Bearer ' + 'a'.repeat(64) },
        redirect: 'error',
      }),
    );
  });
  it('accepts Next internal URL rewriting while checking the actual browser Host', async () => {
    const response = await GET(
      new Request('http://localhost:18760/api/payment-activity', {
        headers: { host: '127.0.0.1:18760', 'sec-fetch-site': 'same-origin' },
      }),
    );
    expect(response.status).toBe(200);
  });

  it('is disabled in production and when not explicitly enabled', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect((await GET(request())).status).toBe(404);
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('STACKR_LNGET_ENABLED', '');
    expect((await GET(request())).status).toBe(404);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('rejects remote hosts, cross-site requests and client parameters', async () => {
    expect((await GET(request('http://elsewhere.example/api/payment-activity'))).status).toBe(403);
    expect((await GET(request(undefined, 'cross-site'))).status).toBe(403);
    expect(
      (await GET(request('http://127.0.0.1:18760/api/payment-activity?db=private'))).status,
    ).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('rejects an external collector URL before fetching', async () => {
    vi.stubEnv('STACKR_LNGET_COLLECTOR_URL', 'https://elsewhere.example');
    expect((await GET(request())).status).toBe(503);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('drops invalid, oversized or secret-bearing upstream responses', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ ...snapshot, token: 'secret' }));
    const response = await GET(request());
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain('secret');
    vi.mocked(fetch).mockResolvedValueOnce(new Response(' '.repeat(2_000_001)));
    expect((await GET(request())).status).toBe(503);
  });
  it('does not reflect collector errors', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error('private path or token'));
    expect(await (await GET(request())).text()).not.toContain('private');
  });
});
