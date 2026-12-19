import type { SignerChain } from '@stackr/signer';

/**
 * Site grants: which chain families each origin may read addresses from and
 * ask to sign for. Stored in `chrome.storage.local` so they survive the MV3
 * worker being stopped. Only the worker reads them: the worker restricts the
 * local area to extension contexts at start.
 */
export const GRANTS_STORAGE_KEY = 'stackr.grants.v1';

export const WALLET_CHAINS: readonly SignerChain[] = ['btc', 'stx', 'eth', 'sol', 'sui'];

export type Grants = Record<string, SignerChain[]>;

function isChain(value: unknown): value is SignerChain {
  return WALLET_CHAINS.some((chain) => chain === value);
}

/**
 * The origin a site may be granted: `https:`, or `http:` on loopback for
 * local development, with nothing after the host. Anything else gives null.
 */
export function normalizeSiteOrigin(origin: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(origin.trim());
  } catch {
    return null;
  }
  const isHttps = parsed.protocol === 'https:';
  const isLoopbackHttp =
    parsed.protocol === 'http:' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
  if (!isHttps && !isLoopbackHttp) return null;
  if (parsed.pathname !== '/' || parsed.search !== '' || parsed.hash !== '') return null;
  if (parsed.username !== '' || parsed.password !== '') return null;
  return parsed.origin;
}

/**
 * Read stored grants. An entry is dropped unless its key is already a valid
 * site origin and its value is a non-empty list of known chains.
 */
export function parseGrants(raw: unknown): Grants {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const grants: Grants = {};
  for (const [origin, chains] of Object.entries(raw)) {
    if (normalizeSiteOrigin(origin) !== origin) continue;
    if (!Array.isArray(chains) || chains.length === 0 || !chains.every(isChain)) continue;
    grants[origin] = WALLET_CHAINS.filter((chain) => chains.includes(chain));
  }
  return grants;
}

export const CHAIN_LABELS: Record<SignerChain, string> = {
  btc: 'Bitcoin',
  stx: 'Stacks',
  eth: 'Ethereum',
  sol: 'Solana',
  sui: 'Sui',
};
