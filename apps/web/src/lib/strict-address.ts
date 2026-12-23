import { sha256 } from '@noble/hashes/sha2';
import { base58, base58check, bech32, bech32m } from '@scure/base';
import { validateAddress, type Chain } from '@stackr/models';

/**
 * Stricter receiving-address check for the Swapped signing route.
 *
 * `validateAddress` from `@stackr/models` checks the shape of an address only,
 * and every surface uses it as a typing aid. A signed checkout URL sends real
 * money to the address, so this check also decodes it: a Solana address must
 * decode to a 32-byte key, and a Bitcoin address must carry a valid
 * base58check or bech32/bech32m checksum. Other chains keep the shared check.
 */

const bitcoinBase58check = base58check(sha256);

/** Mainnet version bytes: P2PKH addresses start with 1, P2SH with 3. */
const P2PKH_VERSION = 0x00;
const P2SH_VERSION = 0x05;
const HASH160_BYTES = 20;
const SOLANA_KEY_BYTES = 32;
const BITCOIN_HRP = 'bc';

function decodesTo<T>(decode: () => T): T | undefined {
  try {
    return decode();
  } catch {
    return undefined;
  }
}

function isValidBase58BitcoinAddress(address: string): boolean {
  const payload = decodesTo(() => bitcoinBase58check.decode(address));
  if (!payload || payload.length !== HASH160_BYTES + 1) return false;
  const version = payload[0];
  if (address.startsWith('1')) return version === P2PKH_VERSION;
  if (address.startsWith('3')) return version === P2SH_VERSION;
  return false;
}

/**
 * BIP-173 / BIP-350: witness version 0 uses bech32 with a 20- or 32-byte
 * program, version 1 (taproot) uses bech32m with a 32-byte program.
 */
function isValidSegwitAddress(address: string): boolean {
  const isTaproot = address.startsWith('bc1p');
  const codec = isTaproot ? bech32m : bech32;
  const decoded = codec.decodeUnsafe(address);
  if (!decoded || decoded.prefix !== BITCOIN_HRP) return false;
  const [version, ...programWords] = decoded.words;
  const program = codec.fromWordsUnsafe(programWords);
  if (!program) return false;
  if (isTaproot) return version === 1 && program.length === 32;
  return version === 0 && (program.length === 20 || program.length === 32);
}

function isValidBitcoinAddress(address: string): boolean {
  return address.startsWith('bc1')
    ? isValidSegwitAddress(address)
    : isValidBase58BitcoinAddress(address);
}

function isValidSolanaAddress(address: string): boolean {
  const key = decodesTo(() => base58.decode(address));
  return key !== undefined && key.length === SOLANA_KEY_BYTES;
}

export function isStrictlyValidAddress(chain: Chain, address: string): boolean {
  if (!validateAddress(chain, address).valid) return false;
  if (chain === 'btc') return isValidBitcoinAddress(address);
  if (chain === 'sol') return isValidSolanaAddress(address);
  return true;
}
