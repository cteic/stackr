import { inscriptionContentUrl } from '@/lib/ordinals-content-origin';
import { validateAddress } from '@stackr/models';
import { isOrdinalInscriptionId } from '@stackr/services';
import { z } from 'zod';

import { checkProxyRateLimit } from '../../proxy-limit';
import { isSameOriginRequest, proxyError, resolveOrdinalsConfig, upstreamSignal } from '../config';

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
/**
 * A self-hosted ord needs one detail call per inscription. Workers Free allows
 * 50 subrequests per invocation, so one list call plus at most 24 details
 * leaves headroom. The client keeps paging, because `total` is still reported.
 */
const ORD_MAX_DETAILS_PER_PAGE = 24;
const ORD_DETAIL_CONCURRENCY = 6;

const RESPONSE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

const OrdAddressResponseSchema = z.object({
  inscriptions: z.array(z.string()).nullish(),
});

const OrdInscriptionDetailSchema = z.object({
  number: z.number().int().nullish(),
  content_type: z.string().nullish(),
  effective_content_type: z.string().nullish(),
});

const XverseInscriptionSchema = z.object({
  id: z.string(),
  number: z.number().int().nullish(),
  name: z.string().nullish(),
  contentType: z.string().nullish(),
  effectiveContentType: z.string().nullish(),
  collectionId: z.string().nullish(),
  collectionName: z.string().nullish(),
  collectionFloorPrice: z.object({ valueInSats: z.string().nullish() }).nullish(),
});

const XverseListSchema = z.object({
  items: z.array(XverseInscriptionSchema),
  total: z.number().int().nonnegative().nullish(),
});

/** The one item shape this route returns, whatever the provider. */
interface OrdinalsItem {
  id: string;
  number?: number;
  name?: string;
  contentType?: string;
  effectiveContentType?: string;
  contentUrl?: string;
  collectionId?: string;
  collectionName?: string;
  collectionFloorPrice?: { valueInSats: string };
}

interface OrdinalsItemFields {
  id: string;
  number?: number | null;
  name?: string | null;
  contentType?: string | null;
  effectiveContentType?: string | null;
  contentUrl?: string | null;
  collectionId?: string | null;
  collectionName?: string | null;
  floorPriceSats?: string | null;
}

function present<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined;
}

/** Builds an item with absent fields left out, so `number` is never invented. */
function toOrdinalsItem(fields: OrdinalsItemFields): OrdinalsItem {
  const {
    id,
    number,
    name,
    contentType,
    effectiveContentType,
    contentUrl,
    collectionId,
    collectionName,
    floorPriceSats,
  } = fields;
  return {
    id,
    ...(present(number) ? { number } : {}),
    ...(present(name) ? { name } : {}),
    ...(present(contentType) ? { contentType } : {}),
    ...(present(effectiveContentType) ? { effectiveContentType } : {}),
    ...(present(contentUrl) ? { contentUrl } : {}),
    ...(present(collectionId) ? { collectionId } : {}),
    ...(present(collectionName) ? { collectionName } : {}),
    ...(present(floorPriceSats) ? { collectionFloorPrice: { valueInSats: floorPriceSats } } : {}),
  };
}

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

/** Runs `task` over `items` with at most `limit` in flight, keeping input order. */
async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  task: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Map<number, R>();
  let next = 0;
  async function worker(): Promise<void> {
    while (next < items.length) {
      const index = next;
      next += 1;
      const item = items[index];
      if (item !== undefined) results.set(index, await task(item));
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return items.flatMap((_, index) => {
    const result = results.get(index);
    return result === undefined ? [] : [result];
  });
}

function listResponse(items: OrdinalsItem[], extra: Record<string, unknown>): Response {
  return Response.json({ items, ...extra, configured: true }, { headers: RESPONSE_HEADERS });
}

async function readOrdDetail(
  normalizedBase: string,
  contentOrigin: string | undefined,
  id: string
): Promise<OrdinalsItem> {
  const contentUrl = inscriptionContentUrl(contentOrigin, id);
  try {
    const detailRes = await fetch(`${normalizedBase}/inscription/${encodeURIComponent(id)}`, {
      headers: { accept: 'application/json' },
      signal: upstreamSignal(),
    });
    if (detailRes.ok) {
      const detail = OrdInscriptionDetailSchema.safeParse(await detailRes.json());
      if (detail.success) {
        return toOrdinalsItem({
          id,
          contentUrl,
          number: detail.data.number,
          contentType: detail.data.content_type,
          effectiveContentType: detail.data.effective_content_type,
        });
      }
    }
  } catch {
    // Fall through to minimal entry if single inscription detail lookup fails.
  }
  return toOrdinalsItem({ id, contentUrl });
}

async function readFromSelfHostedOrd(
  baseUrl: string,
  contentOrigin: string | undefined,
  address: string,
  pagination: Pagination
): Promise<Response> {
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const listRes = await fetch(`${normalizedBase}/address/${encodeURIComponent(address)}`, {
    headers: { accept: 'application/json' },
    signal: upstreamSignal(),
  });
  if (!listRes.ok) return proxyError(502, 'upstream error');

  const parsed = OrdAddressResponseSchema.safeParse(await listRes.json());
  if (!parsed.success) return proxyError(502, 'upstream error');

  const allIds = (parsed.data.inscriptions ?? []).filter(isOrdinalInscriptionId);
  const limit = Math.min(pagination.limit, ORD_MAX_DETAILS_PER_PAGE);
  const ids = allIds.slice(pagination.offset, pagination.offset + limit);
  const items = await mapWithConcurrency(ids, ORD_DETAIL_CONCURRENCY, (id) =>
    readOrdDetail(normalizedBase, contentOrigin, id)
  );

  return listResponse(items, {
    total: allIds.length,
    offset: pagination.offset,
    limit,
    provider: 'ord',
  });
}

async function readFromXverse(
  apiKey: string,
  contentOrigin: string | undefined,
  address: string,
  pagination: Pagination
): Promise<Response> {
  const upstream = await fetch(
    `${ORDINALS_API}/v1/ordinals/address/${encodeURIComponent(address)}/inscriptions?offset=${pagination.offset}&limit=${pagination.limit}`,
    { headers: { 'x-api-key': apiKey }, signal: upstreamSignal() }
  );
  if (!upstream.ok) return proxyError(502, 'upstream error');

  const parsed = XverseListSchema.safeParse(await upstream.json());
  if (!parsed.success) return proxyError(502, 'upstream error');

  const items = parsed.data.items
    .filter((item) => isOrdinalInscriptionId(item.id))
    .map((item) =>
      toOrdinalsItem({
        id: item.id,
        number: item.number,
        name: item.name,
        contentType: item.contentType,
        effectiveContentType: item.effectiveContentType,
        contentUrl: inscriptionContentUrl(contentOrigin, item.id),
        collectionId: item.collectionId,
        collectionName: item.collectionName,
        floorPriceSats: item.collectionFloorPrice?.valueInSats,
      })
    );

  const { total } = parsed.data;
  return listResponse(items, {
    ...(present(total) ? { total } : {}),
    offset: pagination.offset,
    limit: pagination.limit,
    provider: 'xverse',
  });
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

  const { ordApiUrl, xverseApiKey, contentOrigin } = await resolveOrdinalsConfig();

  try {
    if (ordApiUrl) {
      return await readFromSelfHostedOrd(ordApiUrl, contentOrigin, address, pagination);
    }
    if (xverseApiKey) {
      return await readFromXverse(xverseApiKey, contentOrigin, address, pagination);
    }
  } catch {
    return proxyError(502, 'upstream unavailable');
  }

  return Response.json({ items: [], configured: false }, { headers: RESPONSE_HEADERS });
}
