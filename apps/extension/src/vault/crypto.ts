import { z } from 'zod';

/**
 * WebCrypto PBKDF2-SHA256 + AES-256-GCM encrypted vault for the browser
 * extension (ADR 0024). Works identically in MV3 service workers, browser
 * popups, and Node 24 Vitest tests via `globalThis.crypto.subtle`.
 */
export const DEFAULT_PBKDF2_ITERATIONS = 600_000;
/** OWASP's 2023 floor for PBKDF2-HMAC-SHA256; a stored vault below it is refused. */
export const MIN_PBKDF2_ITERATIONS = 600_000;
/** Above this, unlock would hang the worker for minutes: a corrupt or hostile vault. */
export const MAX_PBKDF2_ITERATIONS = 10_000_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;

export const EncryptedVaultSchema = z.object({
  version: z.literal(1),
  kdf: z.literal('PBKDF2-SHA256'),
  iterations: z.number().int().min(MIN_PBKDF2_ITERATIONS).max(MAX_PBKDF2_ITERATIONS),
  saltBase64: z.string().min(1),
  ivBase64: z.string().min(1),
  ciphertextBase64: z.string().min(1),
});

export type EncryptedVault = z.infer<typeof EncryptedVaultSchema>;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number
): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptVault(
  mnemonic: string,
  password: string,
  iterations: number = DEFAULT_PBKDF2_ITERATIONS
): Promise<EncryptedVault> {
  if (password.length < 8) {
    throw new Error('Vault password must be at least 8 characters');
  }
  if (
    !Number.isInteger(iterations) ||
    iterations < MIN_PBKDF2_ITERATIONS ||
    iterations > MAX_PBKDF2_ITERATIONS
  ) {
    throw new Error(
      `PBKDF2 iterations must be a whole number from ${MIN_PBKDF2_ITERATIONS} to ${MAX_PBKDF2_ITERATIONS}`
    );
  }

  const salt = new Uint8Array(new ArrayBuffer(SALT_BYTES));
  const iv = new Uint8Array(new ArrayBuffer(IV_BYTES));
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);

  const key = await deriveAesKey(password, salt, iterations);
  const plaintext = new TextEncoder().encode(mnemonic);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext)
  );
  plaintext.fill(0);

  return {
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations,
    saltBase64: toBase64(salt),
    ivBase64: toBase64(iv),
    ciphertextBase64: toBase64(ciphertext),
  };
}

export async function decryptVault(vault: EncryptedVault, password: string): Promise<string> {
  const parsed = EncryptedVaultSchema.parse(vault);
  const salt = fromBase64(parsed.saltBase64);
  const iv = fromBase64(parsed.ivBase64);
  const ciphertext = fromBase64(parsed.ciphertextBase64);

  const key = await deriveAesKey(password, salt, parsed.iterations);
  try {
    const decrypted = new Uint8Array(
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext)
    );
    const mnemonic = new TextDecoder().decode(decrypted);
    decrypted.fill(0);
    return mnemonic;
  } catch {
    throw new Error('Incorrect vault password');
  }
}
