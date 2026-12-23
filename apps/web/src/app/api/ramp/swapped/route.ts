import { isStrictlyValidAddress } from '@/lib/strict-address';
import { signRampUrl } from '@/lib/swapped-sign';
import { getCloudflareContext } from '@opennextjs/cloudflare';
import { findRampAsset } from '@stackr/features/ramp';
import { z } from 'zod';

import { checkProxyRateLimit } from '../../proxy-limit';

/**
 * Signs a Swapped Ramp widget URL for one asset and one receiving address.
 *
 * Goal: keep the Swapped secret key off the client. The widget only opens for a
 * URL signed with that key, so the browser asks this route for one and frames
 * the result. `SWAPPED_PUBLIC_KEY` and `SWAPPED_SECRET_KEY` are server-only (no
 * `NEXT_PUBLIC_` prefix, so never bundled).
 *
 * Fallback: without both keys the route answers `{ mode: 'demo' }` and the page
 * shows a labelled demo checkout that takes no payment, so local dev and a
 * deploy with no merchant account still have a working /buy. The request is
 * validated the same way in both modes.
 *
 * Abuse surface: a route that signs whatever it is handed would let anyone mint
 * signed URLs under stackr's merchant account, so the input is closed. The
 * asset must be on stackr's own list, the address must be valid for that
 * asset's chain, and no other widget parameter (amount, markup, webhook or
 * redirect target) is accepted from the client. The same origin check and
 * per-client rate limit as the other `/api/*` routes apply.
 */

const MAX_BODY_BYTES = 1024;

const RequestSchema = z.object({
  asset: z.string().min(1).max(32),
  address: z.string().min(1).max(128),
});

function routeError(status: number, message: string): Response {
  return Response.json(
    { error: message },
    { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } }
  );
}

interface BoundedBody {
  text: string;
  tooLarge: boolean;
}

/**
 * Read the request body as UTF-8, counting bytes as they arrive. A declared
 * `Content-Length` over the cap is refused before any read, and the stream is
 * cancelled as soon as the count passes the cap, so an oversized body is never
 * buffered whole. Throws when the body cannot be read or is not valid UTF-8.
 */
async function readBoundedBody(request: Request, maxBytes: number): Promise<BoundedBody> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { text: '', tooLarge: true };
  }
  if (!request.body) {
    return { text: '', tooLarge: false };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        return { text: '', tooLarge: true };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { text: new TextDecoder('utf-8', { fatal: true }).decode(merged), tooLarge: false };
}

interface SwappedKeys {
  publicKey: string;
  secretKey: string;
}

/**
 * Resolve the Swapped key pair: the worker `env` in production, `process.env`
 * (`.dev.vars` / `.env.local`) everywhere `getCloudflareContext` throws.
 */
async function resolveSwappedKeys(): Promise<SwappedKeys | undefined> {
  let publicKey: string | undefined;
  let secretKey: string | undefined;
  try {
    const { env } = await getCloudflareContext({ async: true });
    publicKey = env?.SWAPPED_PUBLIC_KEY;
    secretKey = env?.SWAPPED_SECRET_KEY;
  } catch {
    // Not running inside the Workers/OpenNext runtime, so fall through.
  }
  publicKey ??= process.env.SWAPPED_PUBLIC_KEY;
  secretKey ??= process.env.SWAPPED_SECRET_KEY;
  if (!publicKey || !secretKey) return undefined;
  return { publicKey, secretKey };
}

export async function POST(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const origin = request.headers.get('origin');
  if (origin !== null && origin !== url.origin) {
    return routeError(403, 'cross-origin requests are not allowed');
  }
  if (request.headers.get('sec-fetch-site') !== 'same-origin') {
    return routeError(403, 'cross-origin requests are not allowed');
  }

  if ((await checkProxyRateLimit(request, 'ramp-swapped')) !== 'allowed') {
    return routeError(429, 'rate limit exceeded');
  }

  let body: BoundedBody;
  try {
    body = await readBoundedBody(request, MAX_BODY_BYTES);
  } catch {
    return routeError(400, 'invalid request');
  }
  if (body.tooLarge) {
    return routeError(413, 'request too large');
  }
  const raw = body.text;

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return routeError(400, 'invalid request');
  }
  const parsed = RequestSchema.safeParse(json);
  if (!parsed.success) {
    return routeError(400, 'invalid request');
  }

  const asset = findRampAsset(parsed.data.asset);
  if (!asset) {
    return routeError(400, 'asset not supported');
  }
  const address = parsed.data.address.trim();
  if (!isStrictlyValidAddress(asset.chain, address)) {
    return routeError(400, 'address not valid for this asset');
  }

  const keys = await resolveSwappedKeys();
  if (!keys) {
    return Response.json(
      { mode: 'demo' },
      { headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } }
    );
  }

  const signedUrl = await signRampUrl({
    publicKey: keys.publicKey,
    secretKey: keys.secretKey,
    currencyCode: asset.code,
    walletAddress: address,
  });

  return Response.json(
    { mode: 'live', url: signedUrl },
    { headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } }
  );
}
