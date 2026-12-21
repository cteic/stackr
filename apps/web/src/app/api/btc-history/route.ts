import type { PriceHistoryPoint } from '@stackr/models';
import { btcHistoryPublicUrl, buildBtcLongHistory, topUpBtcLongHistory } from '@stackr/services';

import { checkProxyRateLimit } from '../proxy-limit';

/**
 * Same-origin source for the full BTC daily USD price history.
 *
 * The upstream (blockchain.info `market-price`) is keyless, so this route
 * holds no secret. It exists to do three things once, server-side, instead of
 * in every browser: validate the upstream payload, thin about 6,000 daily
 * points down to weekly beyond the last two years, and share one cached copy
 * across every client. The series changes once a day.
 *
 * The route takes no parameters and forwards nothing from the client, so it
 * cannot relay an arbitrary upstream request. It is still gated the same way
 * as `apps/web/src/app/api/stocks/route.ts`: origin check, then a per-client
 * rate limit. Upstream failures map to a fixed error contract.
 */

// One day at the edge, one hour in the browser. A stale copy may be served for
// up to a week while a fresh one is fetched.
const CACHE_CONTROL = 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800';

// When the Kraken top-up fails the series may end days ago, so that copy is
// kept for an hour at the edge and the next read tries the top-up again.
const CACHE_CONTROL_NO_TOP_UP = 'public, max-age=600, s-maxage=3600, stale-while-revalidate=604800';

interface EdgeCache {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<unknown>;
}

function isEdgeCache(value: unknown): value is EdgeCache {
  return (
    typeof value === 'object' &&
    value !== null &&
    'match' in value &&
    typeof value.match === 'function' &&
    'put' in value &&
    typeof value.put === 'function'
  );
}

/**
 * Resolve Cloudflare's default zone cache (`caches.default`). Only the Workers
 * runtime provides it, so absence disables edge caching rather than failing
 * the route. A Worker response is not stored by the CDN on its own, which is
 * why the route writes to this cache itself.
 */
function resolveEdgeCache(): EdgeCache | undefined {
  if (!('caches' in globalThis)) return undefined;
  const storage: unknown = globalThis.caches;
  if (typeof storage !== 'object' || storage === null || !('default' in storage)) {
    return undefined;
  }
  const candidate: unknown = storage.default;
  return isEdgeCache(candidate) ? candidate : undefined;
}

async function cachedResponse(cache: EdgeCache, key: Request): Promise<Response | undefined> {
  try {
    return await cache.match(key);
  } catch {
    return undefined;
  }
}

async function storeResponse(cache: EdgeCache, key: Request, response: Response): Promise<void> {
  try {
    await cache.put(key, response);
  } catch {
    return;
  }
}

function proxyError(status: number, message: string): Response {
  return Response.json(
    { error: message },
    {
      status,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    }
  );
}

export async function GET(request: Request): Promise<Response> {
  // Same-origin restriction, as on the other proxies: a cross-origin Origin is
  // rejected and Sec-Fetch-Site must positively assert same-origin.
  const url = new URL(request.url);
  const origin = request.headers.get('origin');
  if (origin !== null && origin !== url.origin) {
    return proxyError(403, 'cross-origin requests are not allowed');
  }
  if (request.headers.get('sec-fetch-site') !== 'same-origin') {
    return proxyError(403, 'cross-origin requests are not allowed');
  }

  if ((await checkProxyRateLimit(request, 'btc-history')) !== 'allowed') {
    return proxyError(429, 'rate limit exceeded');
  }

  // The cache key carries no query string: the route has no parameters, so
  // anything a client appends must not fork the cache.
  const edgeCache = resolveEdgeCache();
  const cacheKey = new Request(`${url.origin}${url.pathname}`);
  if (edgeCache) {
    const hit = await cachedResponse(edgeCache, cacheKey);
    if (hit) return hit;
  }

  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(btcHistoryPublicUrl);
  } catch {
    return proxyError(502, 'upstream unavailable');
  }

  if (!upstreamRes.ok) {
    return proxyError(502, 'upstream error');
  }

  // Server-side validation: a malformed or empty upstream body becomes the
  // fixed 502 and is never cached.
  const now = Date.now();
  let history: PriceHistoryPoint[];
  try {
    history = buildBtcLongHistory(await upstreamRes.json(), now);
  } catch {
    return proxyError(502, 'upstream returned an invalid payload');
  }

  // blockchain.info can stop publishing for days; Kraken's public daily closes
  // fill the gap. A Kraken failure still serves the blockchain.info series.
  const { points, toppedUp } = await topUpBtcLongHistory(history, now);

  const response = new Response(JSON.stringify(points), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': toppedUp ? CACHE_CONTROL : CACHE_CONTROL_NO_TOP_UP,
      'X-Content-Type-Options': 'nosniff',
    },
  });

  if (edgeCache) {
    await storeResponse(edgeCache, cacheKey, response.clone());
  }

  return response;
}
