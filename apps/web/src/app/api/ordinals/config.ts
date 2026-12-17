import { getCloudflareContext } from '@opennextjs/cloudflare';

export interface OrdinalsServerConfig {
  ordApiUrl: string | undefined;
  xverseApiKey: string | undefined;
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
  try {
    const { env } = await getCloudflareContext({ async: true });
    if (env?.ORD_API_URL) ordApiUrl = env.ORD_API_URL;
    if (env?.XVERSE_API_KEY) xverseApiKey = env.XVERSE_API_KEY;
  } catch {
    // Not running inside the Workers/OpenNext runtime, fall through.
  }
  return {
    ordApiUrl: ordApiUrl?.trim() || undefined,
    xverseApiKey: xverseApiKey?.trim() || undefined,
  };
}
