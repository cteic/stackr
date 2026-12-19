/**
 * Where the browser loads Ordinals media from. This is a public origin, never
 * the internal `ORD_API_URL` host: the same value also feeds the CSP
 * `frame-src` at build time, so set `ORDINALS_CONTENT_ORIGIN` for the build
 * and the Worker alike. Kept free of imports so `next.config.ts` can use it.
 */
export const DEFAULT_ORDINALS_CONTENT_ORIGIN = 'https://ordinals.com';

/** Returns the https origin of `raw`, or undefined when it is unset or unsafe. */
export function parseOrdinalsContentOrigin(raw: string | undefined): string | undefined {
  const value = raw?.trim();
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

/** Origins the CSP lets HTML inscriptions be framed from. */
export function ordinalsFrameOrigins(configured: string | undefined): string[] {
  const origin = parseOrdinalsContentOrigin(configured);
  return [...new Set([DEFAULT_ORDINALS_CONTENT_ORIGIN, ...(origin ? [origin] : [])])];
}

/** The public `/content/<id>` link for an inscription, or undefined with no origin. */
export function inscriptionContentUrl(origin: string | undefined, id: string): string | undefined {
  return origin === undefined ? undefined : `${origin}/content/${encodeURIComponent(id)}`;
}
