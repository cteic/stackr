import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, expect, describe as feature, it as scenario, vi } from 'vitest';

import { bdd } from '../../../../lib/bdd';

const { given, when, then, and } = bdd;

// Outside the Workers runtime getCloudflareContext throws; the route then
// falls back to process.env, which is the path these tests exercise.
vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: vi.fn(() => {
    throw new Error('not in workers runtime');
  }),
}));

const { POST } = await import('./route');

const BTC_ADDRESS = 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh';
const ETH_ADDRESS = '0x52908400098527886e0f7030069857d2e4169ee7';
const SECRET = 'sk_sandbox_route_secret';

// A first-party browser fetch carries `sec-fetch-site: same-origin` and, behind
// Cloudflare, a resolved `cf-connecting-ip`.
function rampRequest(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request('https://stackr.ie/api/ramp/swapped', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
      'cf-connecting-ip': '203.0.113.20',
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function configure() {
  vi.stubEnv('SWAPPED_PUBLIC_KEY', 'pk_sandbox_route');
  vi.stubEnv('SWAPPED_SECRET_KEY', SECRET);
}

async function errorOf(response: Response): Promise<unknown> {
  const payload: unknown = await response.json();
  return typeof payload === 'object' && payload !== null && 'error' in payload
    ? payload.error
    : undefined;
}

// The test process may carry real Swapped keys. Every scenario starts with none,
// and the ones that need keys set them with configure().
beforeEach(() => {
  vi.stubEnv('SWAPPED_PUBLIC_KEY', '');
  vi.stubEnv('SWAPPED_SECRET_KEY', '');
});

afterEach(() => vi.unstubAllEnvs());

/** A body that streams `chunks` chunks of `chunkBytes` bytes, counting how many were pulled. */
function countingStream(chunks: number, chunkBytes: number) {
  const counter = { pulled: 0, cancelled: false };
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (counter.pulled >= chunks) {
        controller.close();
        return;
      }
      counter.pulled += 1;
      controller.enqueue(new Uint8Array(chunkBytes).fill(0x20));
    },
    cancel() {
      counter.cancelled = true;
    },
  });
  return { stream, counter };
}

feature('POST /api/ramp/swapped', () => {
  scenario('a tracked address gets a signed widget URL', async () => {
    given('both Swapped keys are configured', configure);
    const response = await when('the page asks to buy BTC to a Bitcoin address', () =>
      POST(rampRequest({ asset: 'BTC_BITCOIN', address: BTC_ADDRESS }))
    );
    const payload: unknown = await response.json();
    const url =
      typeof payload === 'object' && payload !== null && 'url' in payload
        ? String(payload.url)
        : '';

    then('the response is 200 and never cached', () => {
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
    });
    and('the URL opens the sandbox widget for that asset and address', () => {
      const parsed = new URL(url);
      expect(parsed.origin).toBe('https://sandbox.swapped.com');
      expect(parsed.searchParams.get('apiKey')).toBe('pk_sandbox_route');
      expect(parsed.searchParams.get('currencyCode')).toBe('BTC_BITCOIN');
      expect(parsed.searchParams.get('walletAddress')).toBe(BTC_ADDRESS);
    });
    and('the signature verifies against the secret key', () => {
      const query = url.slice(url.indexOf('?'), url.indexOf('&signature='));
      const expected = createHmac('sha256', SECRET).update(query).digest('base64');
      expect(new URL(url).searchParams.get('signature')).toBe(expected);
    });
    and('the secret key is not in the response', () => expect(url).not.toContain(SECRET));
  });

  scenario('the client cannot add widget parameters of its own', async () => {
    given('both Swapped keys are configured', configure);
    const response = await when('the request smuggles a markup and a webhook target', () =>
      POST(
        rampRequest({
          asset: 'ETH_ETHEREUM',
          address: ETH_ADDRESS,
          markup: '5',
          responseUrl: 'https://evil.example/hook',
        })
      )
    );
    const payload: unknown = await response.json();
    const url =
      typeof payload === 'object' && payload !== null && 'url' in payload
        ? String(payload.url)
        : '';
    then('only the four known parameters are signed', () =>
      expect([...new URL(url).searchParams.keys()]).toEqual([
        'apiKey',
        'currencyCode',
        'walletAddress',
        'signature',
      ])
    );
  });

  scenario('without keys the route answers demo mode and signs nothing', async () => {
    const response = await when('no Swapped keys are set', () =>
      POST(rampRequest({ asset: 'BTC_BITCOIN', address: BTC_ADDRESS }))
    );
    await then('it answers 200 with mode demo and no URL', async () => {
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ mode: 'demo' });
    });
  });

  scenario('only one of the two keys is not enough to go live', async () => {
    given('only the public key is set', () => vi.stubEnv('SWAPPED_PUBLIC_KEY', 'pk_live_only'));
    const response = await when('a valid request arrives', () =>
      POST(rampRequest({ asset: 'BTC_BITCOIN', address: BTC_ADDRESS }))
    );
    await then('it stays in demo mode', async () =>
      expect(await response.json()).toEqual({ mode: 'demo' })
    );
  });

  scenario('demo mode still refuses a bad address', async () => {
    const response = await when('BTC is sent to an Ethereum address with no keys set', () =>
      POST(rampRequest({ asset: 'BTC_BITCOIN', address: ETH_ADDRESS }))
    );
    then('it answers 400', () => expect(response.status).toBe(400));
  });

  scenario('an asset stackr does not offer is refused', async () => {
    given('both Swapped keys are configured', configure);
    const response = await when('the request names an unlisted asset', () =>
      POST(rampRequest({ asset: 'DOGE', address: BTC_ADDRESS }))
    );
    await then('it answers 400', async () => {
      expect(response.status).toBe(400);
      expect(await errorOf(response)).toBe('asset not supported');
    });
  });

  scenario('an address from the wrong chain is refused', async () => {
    given('both Swapped keys are configured', configure);
    const response = await when('BTC is sent to an Ethereum address', () =>
      POST(rampRequest({ asset: 'BTC_BITCOIN', address: ETH_ADDRESS }))
    );
    await then('it answers 400', async () => {
      expect(response.status).toBe(400);
      expect(await errorOf(response)).toBe('address not valid for this asset');
    });
  });

  scenario('a malformed body is refused', async () => {
    given('both Swapped keys are configured', configure);
    const notJson = await when('the body is not JSON', () => POST(rampRequest('{nope')));
    const wrongShape = await when('the body is missing the address', () =>
      POST(rampRequest({ asset: 'BTC_BITCOIN' }))
    );
    const tooLarge = await when('the body is oversized', () =>
      POST(rampRequest({ asset: 'BTC_BITCOIN', address: 'x'.repeat(2000) }))
    );
    then('each is rejected without signing anything', () => {
      expect(notJson.status).toBe(400);
      expect(wrongShape.status).toBe(400);
      expect(tooLarge.status).toBe(413);
    });
  });

  scenario('the size cap counts UTF-8 bytes, not characters', async () => {
    given('both Swapped keys are configured', configure);
    const body = JSON.stringify({
      asset: 'BTC_BITCOIN',
      address: BTC_ADDRESS,
      extra: 'é'.repeat(500),
    });
    and('the body is under 1 KB in characters but over it in bytes', () => {
      expect(body.length).toBeLessThanOrEqual(1024);
      expect(new TextEncoder().encode(body).byteLength).toBeGreaterThan(1024);
    });
    const response = await when('the multibyte body is posted', () => POST(rampRequest(body)));
    then('it answers 413', () => expect(response.status).toBe(413));
  });

  scenario('a declared Content-Length over the cap is refused before reading', async () => {
    given('both Swapped keys are configured', configure);
    const response = await when('a small valid body claims to be 5000 bytes', () =>
      POST(
        rampRequest({ asset: 'BTC_BITCOIN', address: BTC_ADDRESS }, { 'content-length': '5000' })
      )
    );
    then('it answers 413', () => expect(response.status).toBe(413));
  });

  scenario('an oversized streamed body is cancelled, not buffered whole', async () => {
    given('both Swapped keys are configured', configure);
    const { stream, counter } = countingStream(100, 512);
    // Node needs `duplex: 'half'` for a stream body; the DOM RequestInit type does not list it.
    const init = {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'sec-fetch-site': 'same-origin',
        'cf-connecting-ip': '203.0.113.20',
      },
      body: stream,
      duplex: 'half',
    };
    const response = await when('a 50 KB body streams in with no Content-Length', () =>
      POST(new Request('https://stackr.ie/api/ramp/swapped', init))
    );
    then('it answers 413', () => expect(response.status).toBe(413));
    and('it stopped reading soon after the cap', () => {
      expect(counter.cancelled).toBe(true);
      expect(counter.pulled).toBeLessThan(10);
    });
  });

  scenario('a Solana base58 string that is not a 32-byte key is refused', async () => {
    given('both Swapped keys are configured', configure);
    const sol = await when('SOL is sent to 44 z characters', () =>
      POST(rampRequest({ asset: 'SOL_SOLANA', address: 'z'.repeat(44) }))
    );
    const usdc = await when('USDC on Solana is sent to 44 z characters', () =>
      POST(rampRequest({ asset: 'USDC_SOLANA', address: 'z'.repeat(44) }))
    );
    await then('both answer 400', async () => {
      expect(sol.status).toBe(400);
      expect(await errorOf(sol)).toBe('address not valid for this asset');
      expect(usdc.status).toBe(400);
      expect(await errorOf(usdc)).toBe('address not valid for this asset');
    });
  });

  scenario('a Bitcoin address with a bad checksum is refused', async () => {
    given('both Swapped keys are configured', configure);
    const response = await when('the last character of a bech32 address is changed', () =>
      POST(rampRequest({ asset: 'BTC_BITCOIN', address: `${BTC_ADDRESS.slice(0, -1)}g` }))
    );
    await then('it answers 400', async () => {
      expect(response.status).toBe(400);
      expect(await errorOf(response)).toBe('address not valid for this asset');
    });
  });

  scenario('a real Solana address still gets a signed URL', async () => {
    given('both Swapped keys are configured', configure);
    const response = await when('the page asks to buy USDC to a Solana address', () =>
      POST(
        rampRequest({
          asset: 'USDC_SOLANA',
          address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
        })
      )
    );
    await then('it answers 200 in live mode', async () => {
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ mode: 'live' });
    });
  });

  scenario('a cross-origin caller cannot mint signed URLs', async () => {
    given('both Swapped keys are configured', configure);
    const body = { asset: 'BTC_BITCOIN', address: BTC_ADDRESS };
    const foreignOrigin = await when('another origin posts', () =>
      POST(rampRequest(body, { origin: 'https://evil.example' }))
    );
    const crossSite = await when('the fetch metadata says cross-site', () =>
      POST(rampRequest(body, { 'sec-fetch-site': 'cross-site' }))
    );
    then('both are refused with 403', () => {
      expect(foreignOrigin.status).toBe(403);
      expect(crossSite.status).toBe(403);
    });
  });

  scenario('a caller with no client identity is refused', async () => {
    given('both Swapped keys are configured', configure);
    const response = await when('the request has no client IP header', () =>
      POST(
        new Request('https://stackr.ie/api/ramp/swapped', {
          method: 'POST',
          headers: { 'sec-fetch-site': 'same-origin' },
          body: JSON.stringify({ asset: 'BTC_BITCOIN', address: BTC_ADDRESS }),
        })
      )
    );
    then('it answers 429', () => expect(response.status).toBe(429));
  });
});
