import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: vi.fn(() => {
    throw new Error('not in workers runtime');
  }),
}));

const { GET } = await import('./route');

const ADDRESS = 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr';

function get(address: string, headers: Record<string, string> = {}): Promise<Response> {
  const request = new Request('https://stackr.ie/api/ordinals/address', {
    headers: {
      'sec-fetch-site': 'same-origin',
      'cf-connecting-ip': '203.0.113.20',
      ...headers,
    },
  });
  return GET(request, { params: Promise.resolve({ address }) });
}

describe('/api/ordinals/[address]', () => {
  beforeEach(() => {
    vi.stubEnv('ORD_API_URL', '');
    vi.stubEnv('XVERSE_API_KEY', 'secret-key');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ items: [] }))
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('sends the key upstream and never to the caller', async () => {
    const res = await get(ADDRESS);

    expect(fetch).toHaveBeenCalledWith(
      `https://api.secretkeylabs.io/v1/ordinals/address/${ADDRESS}/inscriptions`,
      { headers: { 'x-api-key': 'secret-key' } }
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('{"items":[]}');
    expect([...res.headers.values()].join()).not.toContain('secret-key');
  });

  it('prefers self-hosted ORD_API_URL when configured', async () => {
    vi.stubEnv('ORD_API_URL', 'https://ord.example.com');
    const inscriptionId = `${'a'.repeat(64)}i0`;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request) => {
        const href = String(url);
        if (href.endsWith(`/address/${ADDRESS}`)) {
          return Response.json({ inscriptions: [inscriptionId] });
        }
        return Response.json({
          id: inscriptionId,
          number: 42,
          content_type: 'image/png',
        });
      })
    );

    const res = await get(ADDRESS);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      configured: true,
      provider: 'ord',
      items: [
        {
          id: inscriptionId,
          number: 42,
          contentType: 'image/png',
          contentUrl: `https://ord.example.com/content/${inscriptionId}`,
        },
      ],
    });
  });

  it.each(['../../v1/runes', 'not-an-address', ''])('refuses %j as an address', async (value) => {
    expect((await get(value)).status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('refuses another site', async () => {
    expect((await get(ADDRESS, { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect((await get(ADDRESS, { origin: 'https://evil.example' })).status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('returns a graceful empty unconfigured fallback when neither ORD_API_URL nor XVERSE_API_KEY is set', async () => {
    vi.stubEnv('XVERSE_API_KEY', '');
    const res = await get(ADDRESS);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ items: [], configured: false });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('hides upstream error details', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response('quota for account 42', { status: 429 }));
    const res = await get(ADDRESS);
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain('account 42');
  });
});
