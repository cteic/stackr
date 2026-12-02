import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import { createCollectorServer } from './server.js';

let server: Server | undefined;
afterEach(async () => {
  if (server) {
    await new Promise<void>((resolve, reject) =>
      server?.close(error => (error ? reject(error) : resolve())),
    );
    server = undefined;
  }
});

async function start(fail = false) {
  const snapshot = vi.fn(() => {
    if (fail) throw new Error('private database path or secret');
    return {
      version: 1,
      network: 'regtest',
      observedAt: '2026-12-02T21:00:00.000Z',
      omitted: 0,
      truncated: false,
      records: [],
    };
  });
  server = createCollectorServer(
    { snapshot: () => ({ ...snapshot(), version: 1, network: 'regtest' }), close() {} },
    'a'.repeat(64),
  );
  await new Promise<void>(resolve => server?.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No local listener.');
  return { url: 'http://127.0.0.1:' + address.port, snapshot };
}
const headers = { Authorization: 'Bearer ' + 'a'.repeat(64) };

describe('loopback payment collector', () => {
  it('requires its private capability, rejects browser origins and exposes only GET activity', async () => {
    const source = await start();
    expect((await fetch(source.url + '/activity')).status).toBe(401);
    expect(
      (
        await fetch(source.url + '/activity', {
          headers: { ...headers, Origin: 'https://elsewhere.example' },
        })
      ).status,
    ).toBe(403);
    expect((await fetch(source.url + '/activity', { method: 'POST', headers })).status).toBe(404);
    expect((await fetch(source.url + '/activity?db=anything', { headers })).status).toBe(404);
    const response = await fetch(source.url + '/activity', { headers });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
    expect(await response.json()).toMatchObject({ network: 'regtest', records: [] });
    expect(source.snapshot).toHaveBeenCalledOnce();
  });
  it('does not expose local errors', async () => {
    const source = await start(true);
    const response = await fetch(source.url + '/activity', { headers });
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain('private');
  });
});
