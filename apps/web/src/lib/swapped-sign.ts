import { SWAPPED_LIVE_ORIGIN, SWAPPED_SANDBOX_ORIGIN } from './swapped-ramp';

/**
 * Server-only: builds the signed Swapped Ramp widget URL.
 *
 * Swapped's scheme: HMAC-SHA256 over the query string including its leading
 * `?`, keyed with the secret key, Base64-encoded, URL-encoded and appended as
 * the last parameter. The query must be encoded the way PHP's
 * `http_build_query` does it, which is `URLSearchParams` plus `*` as `%2A`.
 *
 * Web Crypto is used instead of `node:crypto` so the same code runs in the
 * Workers runtime and under Node.
 */
export interface SignRampUrlInput {
  publicKey: string;
  secretKey: string;
  currencyCode: string;
  walletAddress: string;
}

const SANDBOX_KEY_PREFIX = 'pk_sandbox_';

/** Sandbox keys are served from their own host. Everything else is live. */
export function rampOriginForKey(publicKey: string): string {
  return publicKey.startsWith(SANDBOX_KEY_PREFIX) ? SWAPPED_SANDBOX_ORIGIN : SWAPPED_LIVE_ORIGIN;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

export async function signRampUrl({
  publicKey,
  secretKey,
  currencyCode,
  walletAddress,
}: SignRampUrlInput): Promise<string> {
  const params = new URLSearchParams({ apiKey: publicKey, currencyCode, walletAddress });
  const query = `?${params.toString().replace(/\*/g, '%2A')}`;

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secretKey),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const digest = await crypto.subtle.sign('HMAC', key, encoder.encode(query));
  const signature = toBase64(new Uint8Array(digest));

  return `${rampOriginForKey(publicKey)}/${query}&signature=${encodeURIComponent(signature)}`;
}
