import { describe, expect, it } from 'vitest';

import {
  decryptVault,
  DEFAULT_PBKDF2_ITERATIONS,
  EncryptedVaultSchema,
  encryptVault,
  MAX_PBKDF2_ITERATIONS,
} from './crypto.js';

const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

describe('extension encrypted vault', () => {
  it('defaults to 600,000 PBKDF2-SHA256 iterations', () => {
    expect(DEFAULT_PBKDF2_ITERATIONS).toBe(600_000);
  });

  it('encrypts and decrypts a BIP-39 mnemonic with random salt and IV', async () => {
    const vaultA = await encryptVault(
      TEST_MNEMONIC,
      'correct-horse-battery',
      DEFAULT_PBKDF2_ITERATIONS
    );
    const vaultB = await encryptVault(
      TEST_MNEMONIC,
      'correct-horse-battery',
      DEFAULT_PBKDF2_ITERATIONS
    );

    expect(vaultA.saltBase64).not.toBe(vaultB.saltBase64);
    expect(vaultA.ivBase64).not.toBe(vaultB.ivBase64);
    expect(vaultA.ciphertextBase64).not.toContain('abandon');

    await expect(decryptVault(vaultA, 'correct-horse-battery')).resolves.toBe(TEST_MNEMONIC);
  });

  it('rejects wrong password without leaking plaintext', async () => {
    const vault = await encryptVault(TEST_MNEMONIC, 'strong-passphrase', DEFAULT_PBKDF2_ITERATIONS);
    await expect(decryptVault(vault, 'wrong-passphrase')).rejects.toThrow(
      'Incorrect vault password'
    );
  });

  it('enforces minimum password length', async () => {
    await expect(encryptVault(TEST_MNEMONIC, 'short', DEFAULT_PBKDF2_ITERATIONS)).rejects.toThrow(
      'at least 8 characters'
    );
  });

  it('refuses to create a vault with too few, too many, or fractional iterations', async () => {
    for (const iterations of [10_000, 599_999, MAX_PBKDF2_ITERATIONS + 1, 600_000.5]) {
      await expect(
        encryptVault(TEST_MNEMONIC, 'correct-horse-battery', iterations)
      ).rejects.toThrow('PBKDF2 iterations');
    }
  });

  it('refuses a stored vault whose iteration count is out of range', async () => {
    const vault = await encryptVault(TEST_MNEMONIC, 'correct-horse-battery');
    for (const iterations of [1, 10_000, 1e12, 600_000.5]) {
      expect(EncryptedVaultSchema.safeParse({ ...vault, iterations }).success).toBe(false);
      await expect(
        decryptVault({ ...vault, iterations }, 'correct-horse-battery')
      ).rejects.toThrow();
    }
    expect(EncryptedVaultSchema.safeParse(vault).success).toBe(true);
  });
});
