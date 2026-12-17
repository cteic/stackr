import { validateAddress } from '@stackr/models';
import { z } from 'zod';

import { checkProxyRateLimit } from '../../proxy-limit';
import { isSameOriginRequest, proxyError, resolveOrdinalsConfig } from '../config';

/**
 * Same-origin route that lists the inscriptions an address holds, so
 * server-only `ORD_API_URL` and `XVERSE_API_KEY` never reach the browser.
 * Prefers a self-hosted `ord` server when `ORD_API_URL` is configured, falls
 * back to Xverse when `XVERSE_API_KEY` is set, and returns a graceful empty
 * fallback (`{ items: [], configured: false }`) when neither is configured so
 * `/collectibles` and the dashboard do not show a chain-read error before an
 * indexer is wired.
 */

const ORDINALS_API = 'https://api.secretkeylabs.io';
const DEFAULT_LIMIT = 60;
const MAX_LIMIT = 60;
const MAX_OFFSET = 10_000;

const OrdAddressResponseSchema = z.object({
  inscriptions: z.array(z.string().min(1)).optional(),
});

const OrdInscriptionDetailSchema = z.object({
  id: z.string().min(1).optional(),
  number: z.number().int(),
  content_type: z.string().nullable().optional(),
  effective_content_type: z.string().nullable().optional(),
});

interface Pagination {
  offset: number;
  limit: number;
}

function parseNonNegativeInt(raw: string | null, fallback: number): number | null {
  if (raw === null) return fallback;
  if (!/^\d+$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function parsePagination(url: URL): Pagination | null {
  const offset = parseNonNegativeInt(url.searchParams.get('offset'), 0);
  const limit = parseNonNegativeInt(url.searchParams.get('limit'), DEFAULT_LIMIT);
  if (offset === null || limit === null) return null;
  if (offset > MAX_OFFSET || limit < 1 || limit > MAX_LIMIT) return null;
  return { offset, limit };
}

async function readFromSelfHostedOrd(
  baseUrl: string,
  address: string,
  pagination: Pagination
): Promise<Response> {
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const listRes = await fetch(`${normalizedBase}/address/${encodeURIComponent(address)}`, {
    headers: { accept: 'application/json' },
  });
  if (!listRes.ok) return proxyError(502, 'upstream error');

  const parsed = OrdAddressResponseSchema.safeParse(await listRes.json());
  if (!parsed.success) return proxyError(502, 'upstream error');

  const allIds = parsed.data.inscriptions ?? [];
  const ids = allIds.slice(pagination.offset, pagination.offset + pagination.limit);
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
        number: pagination.offset + index,
        contentUrl: `${normalizedBase}/content/${encodeURIComponent(id)}`,
      };
    })
  );

  return Response.json(
    {
      items,
      total: allIds.length,
      offset: pagination.offset,
      limit: pagination.limit,
      configured: true,
      provider: 'ord',
    },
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
  if (!isSameOriginRequest(request)) {
    return proxyError(403, 'cross-origin requests are not allowed');
  }
  if ((await checkProxyRateLimit(request, 'ordinals')) !== 'allowed') {
    return proxyError(429, 'rate limit exceeded');
  }

  const { address } = await context.params;
  if (!validateAddress('btc', address).valid) {
    return proxyError(400, 'invalid address');
  }

  const pagination = parsePagination(new URL(request.url));
  if (pagination === null) {
    return proxyError(400, 'invalid pagination');
  }

  const { ordApiUrl, xverseApiKey } = await resolveOrdinalsConfig();

  if (ordApiUrl) {
    try {
      return await readFromSelfHostedOrd(ordApiUrl, address, pagination);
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
      `${ORDINALS_API}/v1/ordinals/address/${encodeURIComponent(address)}/inscriptions?offset=${pagination.offset}&limit=${pagination.limit}`,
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
