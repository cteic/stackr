/**
 * Where Solana JSON-RPC portfolio reads go. Shared by the SOL balance adapter
 * and the SOL transaction normalizer so the choice of endpoint — same-origin
 * proxy vs public RPC — lives in exactly one place, mirroring `eth-rpc.ts`.
 * (The wallet-adapter `ConnectionProvider` resolves the same proxy through
 * `apps/web/src/lib/solana-config.ts`; the app layer cannot be imported from
 * this package, hence the twin.)
 */

import { isBrowserWithOrigin } from './runtime.js';
import { ServiceException } from './service-error.js';

/** Same-origin route that proxies Solana JSON-RPC with a server-only key. */
export const SOLANA_PROXY_PATH = '/api/rpc/solana';

/**
 * Public mainnet RPC. Preserved as the fallback for non-browser contexts
 * (SSR/prerender/tests — no origin to resolve the proxy path against) and
 * mirrored server-side by the proxy route when no Helius key is configured.
 * The public endpoint rate-limits aggressively, which is exactly why browser
 * traffic goes through the keyed proxy instead.
 */
export const solanaPublicRpcUrl = 'https://api.mainnet-beta.solana.com';

/** Set once at startup by `configureSolanaRpcUrl`; `null` means the public endpoint. */
let configuredSolanaRpcUrl: string | null = null;

/**
 * Resolve the URL a Solana JSON-RPC read should target.
 *
 * Browser: the same-origin proxy path, so the reads share the server-only
 * Helius key's allowance instead of the public endpoint's aggressive
 * unauthenticated limits. `fetch` resolves the relative path against the
 * document origin.
 *
 * Non-browser (SSR/prerender, tests): there is no origin to resolve a relative
 * path against, so fall back to the public RPC absolute URL.
 *
 * `inBrowser` is a parameter (not read inline) so the resolution is pure and
 * unit-testable for both cases.
 */
export function resolveSolanaRpcUrl(inBrowser: boolean = isBrowserWithOrigin()): string {
  if (inBrowser) return SOLANA_PROXY_PATH;
  return configuredSolanaRpcUrl ?? solanaPublicRpcUrl;
}

/**
 * Check a Solana RPC URL from build-time config. The value is inlined into
 * the app bundle, so it must not carry a key: only a plain `https:` URL with
 * no credentials, query or fragment is accepted. Returns `null` otherwise.
 */
export function parseSolanaRpcUrl(raw: string | undefined): string | null {
  const trimmed = raw?.trim() ?? '';
  if (trimmed === '') return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') {
    return null;
  }
  return url.toString();
}

/**
 * Point the apps that call Solana directly (mobile and the extension) at
 * another RPC endpoint. An empty or unacceptable value keeps the public
 * endpoint. Returns the URL now in effect outside the browser.
 */
export function configureSolanaRpcUrl(raw: string | undefined): string {
  configuredSolanaRpcUrl = parseSolanaRpcUrl(raw);
  return configuredSolanaRpcUrl ?? solanaPublicRpcUrl;
}

/** Shown when a Solana RPC answers 429: the request was refused, not failed. */
export const SOL_NETWORK_BUSY_MESSAGE =
  'The Solana network is busy right now. Wait a moment and try again.';

/** The error a Solana read throws on HTTP 429, so callers can say "try again". */
export function solNetworkBusyError(): ServiceException {
  return new ServiceException({ kind: 'rate-limited', message: SOL_NETWORK_BUSY_MESSAGE });
}
