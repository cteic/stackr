import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: vi.fn(() => {
    throw new Error('not in workers runtime');
  }),
}));

const { GET } = await import('./route');

const ADDRESS = 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr';
const TX_A = 'a'.repeat(64);

function get(address: string, headers: Record<string, string> = {}): Promise<Response> {
  const request = new Request('https://stackr.ie/api/ordinals/address/utxos', {
    headers: {
      'sec-fetch-site': 'same-origin',
      'cf-connecting-ip': '203.0.113.21',
      ...headers,
    },
  });
  return GET(request, { params: Promise.resolve({ address }) });
}

describe('/api/ordinals/[address]/utxos', () => {
  beforeEach(() => {
    vi.stubEnv('ORD_API_URL', '');
    vi.stubEnv('XVERSE_API_KEY', '');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('returns 503 with configured=false when neither ORD_API_URL nor XVERSE_API_KEY is set', async () => {
    const res = await get(ADDRESS);
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ configured: false });
  });

  it('prefers self-hosted ORD_API_URL when configured', async () => {
    vi.stubEnv('ORD_API_URL', 'http://microserver.local:8080');
    vi.stubEnv('XVERSE_API_KEY', 'unused-key');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json([
          { outpoint: `${TX_A}:0`, indexed: true, inscriptions: [`${TX_A}i0`], runes: {} },
        ])
      )
    );

    const res = await get(ADDRESS);
    expect(res.status).toBe(200);
    expect(fetch).toHaveBeenCalledWith(
      `http://microserver.local:8080/outputs/${ADDRESS}`,
      expect.objectContaining({ headers: { accept: 'application/json' } })
    );
    const body = await res.json();
    expect(body).toMatchObject({ provider: 'ord', coversUnconfirmed: false });
    expect(body.items).toHaveLength(1);
  });

  it('uses Xverse v2 when XVERSE_API_KEY is configured and ORD_API_URL is absent', async () => {
    vi.stubEnv('XVERSE_API_KEY', 'secret-xverse-key');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          items: [
            { txid: TX_A, vout: 0, inscriptions: [{ id: `${TX_A}i0`, number: 7 }], runes: [] },
          ],
          total: 1,
          limit: 50,
          offset: 0,
        })
      )
    );

    const res = await get(ADDRESS);
    expect(res.status).toBe(200);
    expect(fetch).toHaveBeenCalledWith(
      `https://api.secretkeylabs.io/v2/ordinals/address/${ADDRESS}/utxo?offset=0&limit=50`,
      expect.objectContaining({ headers: { 'x-api-key': 'secret-xverse-key' } })
    );
    expect([...res.headers.values()].join()).not.toContain('secret-xverse-key');
  });

  it('refuses invalid addresses and cross-origin callers', async () => {
    expect((await get('not-btc')).status).toBe(400);
    expect((await get(ADDRESS, { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
  });
});
