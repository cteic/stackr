import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: vi.fn(() => {
    throw new Error('not in workers runtime');
  }),
}));

const { GET } = await import('./route');

const ADDRESS = 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr';
const ID_A = `${'a'.repeat(64)}i0`;

function inscriptionIds(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `${index.toString(16).padStart(64, '0')}i0`);
}

function hrefOf(url: string | URL | Request): string {
  if (typeof url === 'string') return url;
  if (url instanceof URL) return url.href;
  return url.url;
}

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
    vi.stubEnv('ORDINALS_CONTENT_ORIGIN', '');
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
      { headers: { 'x-api-key': 'secret-key' }, signal: expect.any(AbortSignal) }
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      items: [],
      offset: 60,
      limit: 30,
      provider: 'xverse',
      configured: true,
    });
    expect([...res.headers.values()].join()).not.toContain('secret-key');
  });

  it('defaults pagination to offset=0 and limit=60', async () => {
    const res = await get(ADDRESS);

    expect(fetch).toHaveBeenCalledWith(
      `https://api.secretkeylabs.io/v1/ordinals/address/${ADDRESS}/inscriptions?offset=0&limit=60`,
      { headers: { 'x-api-key': 'secret-key' }, signal: expect.any(AbortSignal) }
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
        },
      ],
    });
  });

  it('never sends the internal ord host to the browser', async () => {
    vi.stubEnv('ORD_API_URL', 'http://10.0.0.5:8080');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request) =>
        hrefOf(url).endsWith(`/address/${ADDRESS}`)
          ? Response.json({ inscriptions: [ID_A] })
          : Response.json({ number: 7, content_type: 'image/png' })
      )
    );

    const body = await (await get(ADDRESS)).text();
    expect(body).not.toContain('10.0.0.5');
    expect(JSON.parse(body).items).toEqual([{ id: ID_A, number: 7, contentType: 'image/png' }]);
  });

  it('builds media links from the public content origin when one is set', async () => {
    vi.stubEnv('ORD_API_URL', 'http://10.0.0.5:8080');
    vi.stubEnv('ORDINALS_CONTENT_ORIGIN', 'https://media.example.com');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request) =>
        hrefOf(url).endsWith(`/address/${ADDRESS}`)
          ? Response.json({ inscriptions: [ID_A] })
          : Response.json({ number: 7 })
      )
    );

    const { items } = await (await get(ADDRESS)).json();
    expect(items[0].contentUrl).toBe(`https://media.example.com/content/${ID_A}`);
  });

  it('omits the number when a detail lookup fails, instead of inventing one', async () => {
    vi.stubEnv('ORD_API_URL', 'https://ord.example.com');
    const ids = inscriptionIds(4);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request) =>
        hrefOf(url).endsWith(`/address/${ADDRESS}`)
          ? Response.json({ inscriptions: ids })
          : new Response('boom', { status: 500 })
      )
    );

    const { items } = await (await get(ADDRESS, {}, 'offset=3')).json();
    expect(items).toEqual([{ id: ids[3] }]);
  });

  it('caps detail lookups per page and runs only a few at once', async () => {
    vi.stubEnv('ORD_API_URL', 'https://ord.example.com');
    const ids = inscriptionIds(100);
    let inFlight = 0;
    let peak = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request) => {
        if (hrefOf(url).endsWith(`/address/${ADDRESS}`)) {
          return Response.json({ inscriptions: ids });
        }
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 1));
        inFlight -= 1;
        return Response.json({ number: 1 });
      })
    );

    const body = await (await get(ADDRESS)).json();
    expect(body.items).toHaveLength(24);
    expect(body).toMatchObject({ total: 100, offset: 0, limit: 24 });
    expect(fetch).toHaveBeenCalledTimes(25);
    expect(peak).toBeLessThanOrEqual(6);
  });

  it('gives every upstream call a timeout and fails cleanly when it fires', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
        expect(init?.signal).toBeInstanceOf(AbortSignal);
        throw new DOMException('The operation timed out.', 'TimeoutError');
      })
    );

    const res = await get(ADDRESS);
    expect(res.status).toBe(502);
  });

  it('validates the Xverse body and returns only known fields', async () => {
    vi.mocked(fetch).mockResolvedValue(
      Response.json({
        items: [
          {
            id: ID_A,
            number: null,
            contentType: 'image/png',
            contentUrl: 'https://untrusted.example/x',
            extra: '<script>',
          },
          { id: 'not-an-inscription', number: 1 },
        ],
        total: 2,
      })
    );

    const body = await (await get(ADDRESS)).json();
    expect(body.items).toEqual([
      {
        id: ID_A,
        contentType: 'image/png',
        contentUrl: `https://ordinals.com/content/${ID_A}`,
      },
    ]);
  });

  it('rejects an Xverse body that does not match the schema', async () => {
    vi.mocked(fetch).mockResolvedValue(Response.json({ items: [{ number: 'one' }] }));
    const res = await get(ADDRESS);
    expect(res.status).toBe(502);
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
