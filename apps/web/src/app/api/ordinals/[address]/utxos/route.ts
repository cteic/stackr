import { getCloudflareContext } from '@opennextjs/cloudflare';
import { validateAddress } from '@stackr/models';
import { createOrdUtxoAssetIndexer, createXverseUtxoAssetIndexer } from '@stackr/services';

import { checkProxyRateLimit } from '../../../proxy-limit';

/**
 * Same-origin route returning per-UTXO Ordinals and Runes metadata for a
 * Bitcoin address. Prefers a self-hosted `ord` server (`ORD_API_URL`) when
 * configured, falls back to Xverse v2 (`XVERSE_API_KEY`), and returns a clear
 * `503 { configured: false }` when neither is set so clients fail closed.
 */

function proxyError(status: number, message: string, extra?: Record<string, unknown>): Response {
  return Response.json(
    { error: message, ...extra },
    { status, headers: { 'Cache-Control': 'no-store' } }
  );
}

async function resolveIndexerConfig(): Promise<{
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
    // Not running inside the Workers/OpenNext runtime, fall through to process.env.
  }
  return { ordApiUrl, xverseApiKey };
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
  if ((await checkProxyRateLimit(request, 'ordinals-utxos')) !== 'allowed') {
    return proxyError(429, 'rate limit exceeded');
  }

  const { address } = await context.params;
  if (!validateAddress('btc', address).valid) {
    return proxyError(400, 'invalid address');
  }

  const { ordApiUrl, xverseApiKey } = await resolveIndexerConfig();
  const hasOrd = Boolean(ordApiUrl?.trim());
  const hasXverse = Boolean(xverseApiKey?.trim());

  if (!hasOrd && !hasXverse) {
    return proxyError(503, 'bitcoin asset indexer is not configured', { configured: false });
  }

  const indexer = hasOrd
    ? createOrdUtxoAssetIndexer({ baseUrl: ordApiUrl })
    : createXverseUtxoAssetIndexer({ apiKey: xverseApiKey });

  const result = await indexer.fetchAddressUtxoAssets(address);
  if (result.status === 'unconfigured') {
    return proxyError(503, result.reason, { configured: false });
  }
  if (result.status === 'failed') {
    return proxyError(502, 'upstream asset indexer failed');
  }

  const items = [...result.byOutpoint.entries()].map(([outpoint, assets]) => ({
    outpoint,
    assets,
  }));

  return Response.json(
    {
      provider: result.provider,
      coversUnconfirmed: result.coversUnconfirmed,
      items,
    },
    {
      headers: {
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    }
  );
}
