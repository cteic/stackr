import { getCloudflareContext } from '@opennextjs/cloudflare';
import { validateAddress } from '@stackr/models';
import { z } from 'zod';

import { checkProxyRateLimit } from '../../proxy-limit';

/**
 * Same-origin route that lists the inscriptions an address holds, so
 * server-only `ORD_API_URL` and `XVERSE_API_KEY` never reach the browser.
 * Prefers a self-hosted `ord` server when `ORD_API_URL` is configured, falls
 * back to Xverse when `XVERSE_API_KEY` is set, and returns a graceful empty
 * fallback (`{ items: [], configured: false }`) when neither is configured so
 * `/collectibles` does not show a chain-read error before an indexer is wired.
 */

const ORDINALS_API = 'https://api.secretkeylabs.io';

const OrdAddressResponseSchema = z.object({
  inscriptions: z.array(z.string().min(1)).optional(),
});

const OrdInscriptionDetailSchema = z.object({
  id: z.string().min(1).optional(),
  number: z.number().int(),
  content_type: z.string().nullable().optional(),
  effective_content_type: z.string().nullable().optional(),
});

function proxyError(status: number, message: string): Response {
  return Response.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function resolveConfig(): Promise<{
  ordApiUrl: string | undefined;
  xverseApiKey: string | undefined;
}> {
  let ordApiUrl = process.env.ORD_API_URL;
  let xverseApiKey = process.env.XVERSE_API_KEY;
  try {
    const { env } = await getCloudflareContext({ async: true });
    if (env?.ORD_API_URL) ordApiUrl = env.ORD_API_URL;
    if (env?.XVERSE_API_KEY) xverseApiKey = env.XVERSE_API_KEY;
  } catch {
    // Not running inside the Workers/OpenNext runtime, fall through.
  }
  return { ordApiUrl: ordApiUrl?.trim(), xverseApiKey: xverseApiKey?.trim() };
}

async function readFromSelfHostedOrd(baseUrl: string, address: string): Promise<Response> {
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const listRes = await fetch(`${normalizedBase}/address/${encodeURIComponent(address)}`, {
    headers: { accept: 'application/json' },
  });
  if (!listRes.ok) return proxyError(502, 'upstream error');

  const parsed = OrdAddressResponseSchema.safeParse(await listRes.json());
  if (!parsed.success) return proxyError(502, 'upstream error');

  const ids = (parsed.data.inscriptions ?? []).slice(0, 60);
  const items = await Promise.all(
    ids.map(async (id, index) => {
      try {
        const detailRes = await fetch(`${normalizedBase}/inscription/${encodeURIComponent(id)}`, {
          headers: { accept: 'application/json' },
        });
        if (detailRes.ok) {
          const detail = OrdInscriptionDetailSchema.safeParse(await detailRes.json());
          if (detail.success) {
            return {
              id,
              number: detail.data.number,
              contentType: detail.data.content_type ?? undefined,
              effectiveContentType: detail.data.effective_content_type ?? undefined,
              contentUrl: `${normalizedBase}/content/${encodeURIComponent(id)}`,
            };
          }
        }
      } catch {
        // Fall through to minimal entry if single inscription detail lookup fails.
      }
      return {
        id,
        number: index,
        contentUrl: `${normalizedBase}/content/${encodeURIComponent(id)}`,
      };
    })
  );

  return Response.json(
    { items, configured: true, provider: 'ord' },
    {
      headers: {
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    }
  );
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

  const { ordApiUrl, xverseApiKey } = await resolveConfig();

  if (ordApiUrl) {
    try {
      return await readFromSelfHostedOrd(ordApiUrl, address);
    } catch {
      return proxyError(502, 'upstream unavailable');
    }
  }

  if (!xverseApiKey) {
    return Response.json(
      { items: [], configured: false },
      {
        status: 200,
        headers: {
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      }
    );
  }

  try {
    const upstream = await fetch(
      `${ORDINALS_API}/v1/ordinals/address/${encodeURIComponent(address)}/inscriptions`,
      { headers: { 'x-api-key': xverseApiKey } }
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
