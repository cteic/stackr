import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: vi.fn(() => {
    throw new Error('not in workers runtime');
  }),
}));

const { GET } = await import('./route');

const ADDRESS = 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr';

function get(address: string, headers: Record<string, string> = {}, query = ''): Promise<Response> {
  const suffix = query ? `?${query}` : '';
  const request = new Request(`https://stackr.ie/api/ordinals/address${suffix}`, {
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

  it('sends the key and pagination parameters upstream and never leaks the key', async () => {
    const res = await get(ADDRESS, {}, 'offset=60&limit=30');

    expect(fetch).toHaveBeenCalledWith(
      `https://api.secretkeylabs.io/v1/ordinals/address/${ADDRESS}/inscriptions?offset=60&limit=30`,
      { headers: { 'x-api-key': 'secret-key' } }
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('{"items":[]}');
    expect([...res.headers.values()].join()).not.toContain('secret-key');
  });

  it('defaults pagination to offset=0 and limit=60', async () => {
    const res = await get(ADDRESS);

    expect(fetch).toHaveBeenCalledWith(
      `https://api.secretkeylabs.io/v1/ordinals/address/${ADDRESS}/inscriptions?offset=0&limit=60`,
      { headers: { 'x-api-key': 'secret-key' } }
    );
    expect(res.status).toBe(200);
  });

  it.each(['offset=-1', 'offset=abc', 'limit=0', 'limit=61', 'offset=20000'])(
    'rejects invalid pagination query %j',
    async (query) => {
      const res = await get(ADDRESS, {}, query);
      expect(res.status).toBe(400);
      expect(fetch).not.toHaveBeenCalled();
    }
  );

  it('prefers self-hosted ORD_API_URL and paginates slices with total', async () => {
    vi.stubEnv('ORD_API_URL', 'https://ord.example.com');
    const firstId = `${'a'.repeat(64)}i0`;
    const secondId = `${'b'.repeat(64)}i0`;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request) => {
        const href = String(url);
        if (href.endsWith(`/address/${ADDRESS}`)) {
          return Response.json({ inscriptions: [firstId, secondId] });
        }
        return Response.json({
          id: secondId,
          number: 42,
          content_type: 'image/png',
        });
      })
    );

    const res = await get(ADDRESS, {}, 'offset=1&limit=1');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      configured: true,
      provider: 'ord',
      total: 2,
      offset: 1,
      limit: 1,
      items: [
        {
          id: secondId,
          number: 42,
          contentType: 'image/png',
          contentUrl: `https://ord.example.com/content/${secondId}`,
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
