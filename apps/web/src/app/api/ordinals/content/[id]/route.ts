import { MAX_TEXT_PREVIEW_BYTES } from '@/lib/nft-text-preview';
import { isOrdinalInscriptionId, isTextPreviewContentType } from '@stackr/services';

import { checkProxyRateLimit } from '../../../proxy-limit';
import { isSameOriginRequest, proxyError, resolveOrdinalsConfig } from '../../config';

const DEFAULT_ORDINALS_CONTENT_ORIGIN = 'https://ordinals.com';

interface RouteContext {
  params: Promise<{ id: string }>;
}

interface BoundedTextResult {
  text: string;
  truncated: boolean;
}

function bareContentType(header: string | null): string | undefined {
  if (!header) return undefined;
  return header.split(';')[0]?.trim().toLowerCase() || undefined;
}

async function readBoundedText(response: Response, maxBytes: number): Promise<BoundedTextResult> {
  if (!response.body) {
    const raw = await response.text();
    const encoded = new TextEncoder().encode(raw);
    if (encoded.byteLength <= maxBytes) {
      return { text: raw, truncated: false };
    }
    return {
      text: new TextDecoder().decode(encoded.subarray(0, maxBytes)),
      truncated: true,
    };
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  let truncated = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      const remaining = maxBytes - totalBytes;
      if (value.byteLength > remaining) {
        if (remaining > 0) {
          chunks.push(value.subarray(0, remaining));
          totalBytes += remaining;
        }
        truncated = true;
        await reader.cancel();
        break;
      }

      chunks.push(value);
      totalBytes += value.byteLength;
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

  return {
    text: new TextDecoder('utf-8', { fatal: false }).decode(merged),
    truncated,
  };
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  if (!isSameOriginRequest(request)) {
    return proxyError(403, 'cross-origin requests are not allowed');
  }
  if ((await checkProxyRateLimit(request, 'ordinals-content')) !== 'allowed') {
    return proxyError(429, 'rate limit exceeded');
  }

  const { id } = await context.params;
  if (!isOrdinalInscriptionId(id)) {
    return proxyError(400, 'invalid inscription id');
  }

  const { ordApiUrl, xverseApiKey } = await resolveOrdinalsConfig();
  if (!ordApiUrl && !xverseApiKey) {
    return proxyError(404, 'ordinals indexer not configured');
  }

  const baseUrl = ordApiUrl ? ordApiUrl.replace(/\/+$/, '') : DEFAULT_ORDINALS_CONTENT_ORIGIN;
  const upstreamUrl = `${baseUrl}/content/${encodeURIComponent(id)}`;

  try {
    const upstream = await fetch(upstreamUrl, {
      headers: { accept: 'text/plain, application/json;q=0.9' },
    });
    if (!upstream.ok) return proxyError(502, 'upstream error');

    const contentType = bareContentType(upstream.headers.get('content-type'));
    if (!isTextPreviewContentType(contentType)) {
      await upstream.body?.cancel();
      return proxyError(415, 'unsupported preview content type');
    }

    const { text, truncated } = await readBoundedText(upstream, MAX_TEXT_PREVIEW_BYTES);
    return Response.json(
      { text, truncated, contentType },
      {
        headers: {
          'Cache-Control': 'public, max-age=3600',
          'X-Content-Type-Options': 'nosniff',
        },
      }
    );
  } catch {
    return proxyError(502, 'upstream unavailable');
  }
}
