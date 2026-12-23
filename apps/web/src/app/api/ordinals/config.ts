import 'server-only';

import {
  DEFAULT_ORDINALS_CONTENT_ORIGIN,
  parseOrdinalsContentOrigin,
} from '@/lib/ordinals-content-origin';
import { getCloudflareContext } from '@opennextjs/cloudflare';

export interface OrdinalsServerConfig {
  ordApiUrl: string | undefined;
  xverseApiKey: string | undefined;
  /** Public https origin the browser loads media from; never `ordApiUrl`. */
  contentOrigin: string | undefined;
}

/** Time allowed for any one upstream indexer call. */
export const UPSTREAM_TIMEOUT_MS = 8_000;

export function upstreamSignal(): AbortSignal {
  return AbortSignal.timeout(UPSTREAM_TIMEOUT_MS);
}

export function proxyError(status: number, message: string): Response {
  return Response.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } });
}

export function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get('origin');
  const isCrossOrigin = origin !== null && origin !== new URL(request.url).origin;
  return !isCrossOrigin && request.headers.get('sec-fetch-site') === 'same-origin';
}

export async function resolveOrdinalsConfig(): Promise<OrdinalsServerConfig> {
  let ordApiUrl = process.env.ORD_API_URL;
  let xverseApiKey = process.env.XVERSE_API_KEY;
  let contentOriginRaw = process.env.ORDINALS_CONTENT_ORIGIN;
  try {
    const { env } = await getCloudflareContext({ async: true });
    if (env?.ORD_API_URL) ordApiUrl = env.ORD_API_URL;
    if (env?.XVERSE_API_KEY) xverseApiKey = env.XVERSE_API_KEY;
    if (env?.ORDINALS_CONTENT_ORIGIN) contentOriginRaw = env.ORDINALS_CONTENT_ORIGIN;
  } catch {
    // Not running inside the Workers/OpenNext runtime, fall through.
  }
  const resolvedOrdApiUrl = ordApiUrl?.trim() || undefined;
  const resolvedXverseApiKey = xverseApiKey?.trim() || undefined;
  // A self-hosted ord is usually private, so it gets no public media origin
  // unless one is set. Xverse content is served by the public default.
  const fallbackOrigin =
    resolvedOrdApiUrl === undefined && resolvedXverseApiKey !== undefined
      ? DEFAULT_ORDINALS_CONTENT_ORIGIN
      : undefined;
  return {
    ordApiUrl: resolvedOrdApiUrl,
    xverseApiKey: resolvedXverseApiKey,
    contentOrigin: parseOrdinalsContentOrigin(contentOriginRaw) ?? fallbackOrigin,
  };
}
