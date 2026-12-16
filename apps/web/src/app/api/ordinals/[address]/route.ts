import { getCloudflareContext } from '@opennextjs/cloudflare';
import { validateAddress } from '@stackr/models';

import { checkProxyRateLimit } from '../../proxy-limit';

/**
 * Same-origin route that lists the inscriptions an address holds, so the
 * server-only `XVERSE_API_KEY` never reaches the browser. The caller supplies
 * only an address, which is validated here, so the route can't be used to
 * reach any other upstream path. Unlike the other proxies there is no keyless
 * fallback, because the provider has none.
 */

const ORDINALS_API = 'https://api.secretkeylabs.io';

function proxyError(status: number, message: string): Response {
  return Response.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function resolveApiKey(): Promise<string | undefined> {
  try {
    const { env } = await getCloudflareContext({ async: true });
    if (env?.XVERSE_API_KEY) return env.XVERSE_API_KEY;
  } catch {
    // Not running inside the Workers/OpenNext runtime, fall through.
  }
  return process.env.XVERSE_API_KEY;
}

interface RouteContext {
  params: Promise<{ address: string }>;
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  const origin = request.headers.get('origin');
  const isCrossOrigin = origin !== null && origin !== new URL(request.url).origin;
  if (isCrossOrigin || request.headers.get('sec-fetch-site') !== 'same-origin') {
    return proxyError(403, 'cross-origin requests are not allowed');
  }
  if ((await checkProxyRateLimit(request, 'ordinals')) !== 'allowed') {
    return proxyError(429, 'rate limit exceeded');
  }

  const { address } = await context.params;
  if (!validateAddress('btc', address).valid) {
    return proxyError(400, 'invalid address');
  }

  const apiKey = await resolveApiKey();
  if (!apiKey) return proxyError(503, 'ordinals are not configured');

  try {
    const upstream = await fetch(
      `${ORDINALS_API}/v1/ordinals/address/${encodeURIComponent(address)}/inscriptions`,
      { headers: { 'x-api-key': apiKey } }
    );
    if (!upstream.ok) return proxyError(502, 'upstream error');

    return new Response(await upstream.text(), {
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return proxyError(502, 'upstream unavailable');
  }
}
