import { describe, expect, it } from 'vitest';

import { decryptVault, DEFAULT_PBKDF2_ITERATIONS, encryptVault } from './crypto.js';

const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

describe('extension encrypted vault', () => {
  it('defaults to 600,000 PBKDF2-SHA256 iterations', () => {
    expect(DEFAULT_PBKDF2_ITERATIONS).toBe(600_000);
  });

  it('encrypts and decrypts a BIP-39 mnemonic with random salt and IV', async () => {
    const vaultA = await encryptVault(TEST_MNEMONIC, 'correct-horse-battery', 10_000);
    const vaultB = await encryptVault(TEST_MNEMONIC, 'correct-horse-battery', 10_000);

    expect(vaultA.saltBase64).not.toBe(vaultB.saltBase64);
    expect(vaultA.ivBase64).not.toBe(vaultB.ivBase64);
    expect(vaultA.ciphertextBase64).not.toContain('abandon');

    await expect(decryptVault(vaultA, 'correct-horse-battery')).resolves.toBe(TEST_MNEMONIC);
  });

  it('rejects wrong password without leaking plaintext', async () => {
    const vault = await encryptVault(TEST_MNEMONIC, 'strong-passphrase', 10_000);
    await expect(decryptVault(vault, 'wrong-passphrase')).rejects.toThrow(
      'Incorrect vault password'
    );
  });

  it('enforces minimum password length', async () => {
    await expect(encryptVault(TEST_MNEMONIC, 'short', 10_000)).rejects.toThrow(
      'at least 8 characters'
    );
  });
});
