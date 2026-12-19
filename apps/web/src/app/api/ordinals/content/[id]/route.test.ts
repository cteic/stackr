import { MAX_TEXT_PREVIEW_BYTES } from '@/lib/nft-text-preview';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: vi.fn(() => {
    throw new Error('not in workers runtime');
  }),
}));

const { GET } = await import('./route');

const VALID_ID = `${'a'.repeat(64)}i0`;

function get(id: string, headers: Record<string, string> = {}): Promise<Response> {
  const request = new Request(`https://stackr.ie/api/ordinals/content/${id}`, {
    headers: {
      'sec-fetch-site': 'same-origin',
      'cf-connecting-ip': '203.0.113.21',
      ...headers,
    },
  });
  return GET(request, { params: Promise.resolve({ id }) });
}

describe('/api/ordinals/content/[id]', () => {
  beforeEach(() => {
    vi.stubEnv('ORD_API_URL', 'https://ord.example.com');
    vi.stubEnv('XVERSE_API_KEY', '');
    vi.stubEnv('ORDINALS_CONTENT_ORIGIN', '');
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('{"p":"brc-20","op":"mint","tick":"ordi"}', {
            status: 200,
            headers: { 'content-type': 'application/json; charset=utf-8' },
          })
      )
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('returns bounded JSON text preview from self-hosted ORD_API_URL', async () => {
    const res = await get(VALID_ID);

    expect(fetch).toHaveBeenCalledWith(`https://ord.example.com/content/${VALID_ID}`, {
      headers: { accept: 'text/plain, application/json;q=0.9' },
      signal: expect.any(AbortSignal),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      text: '{"p":"brc-20","op":"mint","tick":"ordi"}',
      truncated: false,
      contentType: 'application/json',
    });
  });

  it('falls back to ordinals.com content host when only XVERSE_API_KEY is set', async () => {
    vi.stubEnv('ORD_API_URL', '');
    vi.stubEnv('XVERSE_API_KEY', 'secret-key');

    const res = await get(VALID_ID);

    expect(fetch).toHaveBeenCalledWith(`https://ordinals.com/content/${VALID_ID}`, {
      headers: { accept: 'text/plain, application/json;q=0.9' },
      signal: expect.any(AbortSignal),
    });
    expect(res.status).toBe(200);
  });

  it('truncates oversized text bodies at MAX_TEXT_PREVIEW_BYTES', async () => {
    const oversized = 'x'.repeat(MAX_TEXT_PREVIEW_BYTES + 500);
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(oversized, {
            status: 200,
            headers: { 'content-type': 'text/plain' },
          })
      )
    );

    const res = await get(VALID_ID);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      text: 'x'.repeat(MAX_TEXT_PREVIEW_BYTES),
      truncated: true,
      contentType: 'text/plain',
    });
  });

  it('rejects HTML and binary upstream responses with 415', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('<script>alert(1)</script>', {
            status: 200,
            headers: { 'content-type': 'text/html; charset=utf-8' },
          })
      )
    );

    const res = await get(VALID_ID);
    expect(res.status).toBe(415);
  });

  it.each(['not-an-id', `../${VALID_ID}`, ''])('rejects invalid inscription id %j', async (id) => {
    const res = await get(id);
    expect(res.status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('fails cleanly when the upstream call times out', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new DOMException('The operation timed out.', 'TimeoutError');
      })
    );
    const res = await get(VALID_ID);
    expect(res.status).toBe(502);
  });

  it('treats a response with no body stream as empty instead of reading it whole', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { headers: { 'content-type': 'text/plain' } }))
    );
    const res = await get(VALID_ID);
    expect(await res.json()).toMatchObject({ text: '', truncated: false });
  });

  it('rejects cross-origin requests', async () => {
    expect((await get(VALID_ID, { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect((await get(VALID_ID, { origin: 'https://evil.example' })).status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('returns 404 when neither ORD_API_URL nor XVERSE_API_KEY is configured', async () => {
    vi.stubEnv('ORD_API_URL', '');
    vi.stubEnv('XVERSE_API_KEY', '');

    const res = await get(VALID_ID);
    expect(res.status).toBe(404);
    expect(fetch).not.toHaveBeenCalled();
  });
});
