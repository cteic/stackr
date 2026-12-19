import { isAddress } from 'viem';

import type { Chain } from './chain.js';

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

const patterns: Record<Chain, { regex: RegExp; description: string }> = {
  btc: {
    regex:
      /^(1[a-km-zA-HJ-NP-Z1-9]{25,34}|3[a-km-zA-HJ-NP-Z1-9]{25,34}|bc1q[a-z0-9]{38,59}|bc1p[a-z0-9]{58})$/,
    description: 'BTC address must start with 1, 3, bc1q, or bc1p',
  },
  eth: {
    regex: /^0x[0-9a-fA-F]{40}$/,
    description: 'ETH address must start with 0x followed by 40 hex characters',
  },
  stx: {
    // c32check encodes 24 bytes in 24–39 characters, plus the two-character prefix.
    // I, L and O are accepted aliases for 1, 1 and 0.
    regex: /^(SP|ST)[0-9A-TV-Z]{24,39}$/,
    description: 'STX address must start with SP or ST and have a 24–39 character c32 body',
  },
  sol: {
    regex: /^[1-9A-HJ-NP-Za-km-z]{32,44}$/,
    description: 'SOL address must be 32-44 base58 characters',
  },
  sui: {
    // A Sui address is a 32-byte value, rendered as 0x + 64 hex characters.
    regex: /^0x[0-9a-fA-F]{64}$/,
    description: 'SUI address must start with 0x followed by 64 hex characters',
  },
};

const ETH_CHECKSUM_ERROR =
  'ETH address checksum does not match. Check for a typo, or paste it in all lowercase';

/**
 * EIP-55: an all-lowercase or all-uppercase hex body carries no checksum and
 * is accepted as is. A mixed-case body is a checksum, and must match exactly.
 */
function hasValidEthChecksum(address: string): boolean {
  const body = address.slice(2);
  if (body === body.toLowerCase() || body === body.toUpperCase()) return true;
  return isAddress(address, { strict: true });
}

export function validateAddress(chain: Chain, address: string): ValidationResult {
  if (chain === 'stx' && address.length > 41) {
    return { valid: false, error: patterns.stx.description };
  }

  if (!address.trim()) {
    return { valid: false, error: 'Address is required' };
  }

  const { regex, description } = patterns[chain];

  if (!regex.test(address)) {
    return { valid: false, error: description };
  }

  if (chain === 'eth' && !hasValidEthChecksum(address)) {
    return { valid: false, error: ETH_CHECKSUM_ERROR };
  }

  return { valid: true };
}
