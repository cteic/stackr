import { validateAddress } from '@stackr/models';
import { describe, expect, it } from 'vitest';

import { isStrictlyValidAddress } from './strict-address';

const VALID_BITCOIN = {
  p2pkh: '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa',
  p2sh: '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy',
  p2wpkh: 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh',
  p2wsh: 'bc1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qccfmv3',
  p2tr: 'bc1p5d7rjq7g6rdk2yhzks9smlaqtedr4dekq08ge8ztwac72sfr9rusxg3297',
};

/** Each address with its last character changed: the shape still passes, the checksum does not. */
const CORRUPTED_BITCOIN = {
  p2pkh: '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb',
  p2sh: '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLz',
  p2wpkh: 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlg',
  p2wsh: 'bc1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qccfmv4',
  p2tr: 'bc1p5d7rjq7g6rdk2yhzks9smlaqtedr4dekq08ge8ztwac72sfr9rusxg3298',
};

const VALID_SOLANA = [
  '11111111111111111111111111111111',
  'So11111111111111111111111111111111111111112',
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
];

describe('isStrictlyValidAddress', () => {
  it.each(Object.entries(VALID_BITCOIN))('accepts a real %s Bitcoin address', (_, address) => {
    expect(isStrictlyValidAddress('btc', address)).toBe(true);
  });

  it.each(Object.entries(CORRUPTED_BITCOIN))(
    'rejects a %s Bitcoin address with a corrupted checksum',
    (_, address) => {
      expect(validateAddress('btc', address).valid).toBe(true);
      expect(isStrictlyValidAddress('btc', address)).toBe(false);
    }
  );

  it('rejects a segwit v0 program encoded with the taproot checksum and the reverse', () => {
    // Same data, wrong prefix letter: the bech32 variant no longer matches the witness version.
    expect(isStrictlyValidAddress('btc', `bc1p${VALID_BITCOIN.p2wsh.slice(4)}`)).toBe(false);
    expect(isStrictlyValidAddress('btc', `bc1q${VALID_BITCOIN.p2tr.slice(4)}`)).toBe(false);
  });

  it.each(VALID_SOLANA)('accepts the real Solana address %s', (address) => {
    expect(isStrictlyValidAddress('sol', address)).toBe(true);
  });

  it('rejects a base58 string that does not decode to a 32-byte Solana key', () => {
    const tooLong = 'z'.repeat(44);
    expect(validateAddress('sol', tooLong).valid).toBe(true);
    expect(isStrictlyValidAddress('sol', tooLong)).toBe(false);
  });

  it('keeps the shared check for other chains', () => {
    expect(isStrictlyValidAddress('eth', '0x52908400098527886e0f7030069857d2e4169ee7')).toBe(true);
    expect(isStrictlyValidAddress('eth', VALID_BITCOIN.p2wpkh)).toBe(false);
  });

  it('rejects an address from another chain', () => {
    expect(isStrictlyValidAddress('btc', VALID_SOLANA[2] ?? '')).toBe(false);
    expect(isStrictlyValidAddress('sol', VALID_BITCOIN.p2pkh)).toBe(false);
  });
});
