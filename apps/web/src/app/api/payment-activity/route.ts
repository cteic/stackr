import { parseLngetSnapshot } from '@stackr/payment-activity/live';

const responseHeaders = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

function errorResponse(status: number): Response {
  return Response.json(
    { error: 'local_tracking_unavailable' },
    { status, headers: responseHeaders },
  );
}

export async function GET(request: Request): Promise<Response> {
  if (process.env.NODE_ENV !== 'development' || process.env.STACKR_LNGET_ENABLED !== '1')
    return errorResponse(404);
  const incoming = new URL(request.url);
  let viewer: URL;
  try {
    viewer = new URL(process.env.STACKR_LNGET_VIEWER_ORIGIN ?? '');
  } catch {
    return errorResponse(503);
  }
  if (
    viewer.protocol !== 'http:' ||
    viewer.hostname !== '127.0.0.1' ||
    viewer.username ||
    viewer.password ||
    viewer.pathname !== '/' ||
    viewer.search ||
    viewer.hash
  )
    return errorResponse(503);
  if (
    incoming.protocol !== 'http:' ||
    incoming.search ||
    request.headers.get('host') !== viewer.host ||
    request.headers.get('sec-fetch-site') !== 'same-origin' ||
    (request.headers.has('origin') && request.headers.get('origin') !== viewer.origin)
  )
    return errorResponse(403);
  const endpoint = process.env.STACKR_LNGET_COLLECTOR_URL;
  const token = process.env.STACKR_LNGET_COLLECTOR_TOKEN;
  if (!endpoint || !token || !/^[a-f0-9]{64}$/.test(token)) return errorResponse(503);
  try {
    const upstream = new URL(endpoint);
    if (
      upstream.protocol !== 'http:' ||
      upstream.hostname !== '127.0.0.1' ||
      upstream.username ||
      upstream.password ||
      upstream.pathname !== '/' ||
      upstream.search ||
      upstream.hash
    )
      return errorResponse(503);
    const response = await fetch(new URL('/activity', upstream), {
      headers: { Authorization: 'Bearer ' + token },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return errorResponse(503);
    const reader = response.body?.getReader();
    if (!reader) return errorResponse(503);
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.byteLength;
        if (size > 2_000_000) {
          await reader.cancel();
          return errorResponse(503);
        }
        chunks.push(chunk.value);
      }
    } finally {
      reader.releaseLock();
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const snapshot = parseLngetSnapshot(new TextDecoder().decode(bytes));
    return Response.json(snapshot, { headers: responseHeaders });
  } catch {
    return errorResponse(503);
  }
}
