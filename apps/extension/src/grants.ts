import type { SignerChain } from '@stackr/signer';

/**
 * Site grants: which chain families each origin may read addresses from and
 * ask to sign for. Stored in `chrome.storage.local` so they survive the MV3
 * worker being stopped. The content script watches this key to tell the page
 * when its own grant is removed.
 */
export const GRANTS_STORAGE_KEY = 'stackr.grants.v1';

export const WALLET_CHAINS: readonly SignerChain[] = ['btc', 'stx', 'eth', 'sol', 'sui'];

export type Grants = Record<string, SignerChain[]>;

function isChain(value: unknown): value is SignerChain {
  return WALLET_CHAINS.some((chain) => chain === value);
}

/** Read stored grants; an entry that is not a list of known chains is dropped. */
export function parseGrants(raw: unknown): Grants {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const grants: Grants = {};
  for (const [origin, chains] of Object.entries(raw)) {
    if (!Array.isArray(chains) || !chains.every(isChain)) continue;
    grants[origin] = chains.filter(isChain);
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

/** Chains an origin had before and does not have now. */
export function lostChains(
  before: readonly SignerChain[],
  after: readonly SignerChain[]
): SignerChain[] {
  return before.filter((chain) => !after.includes(chain));
}
