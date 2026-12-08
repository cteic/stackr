import { GoIntegrityError } from './errors.ts';
import { isRecord, isSafeInteger, isString } from './guards.ts';

/** One file the build wrote, as `go-wasm-build` records it. */
export interface ManifestFile {
  /** File name, relative to the manifest. */
  name: string;
  /** Size in bytes, before compression. */
  bytes: number;
  /** Subresource Integrity digest, for example `sha384-...`. */
  integrity: string;
}

/**
 * What `go-wasm-build` writes next to the module: the Go version for `expectedGoVersion`,
 * and the module and its `wasm_exec.js` with their sizes and digests.
 */
export interface WasmManifest {
  goVersion: string;
  wasm: ManifestFile;
  wasmExec: ManifestFile;
}

/** The manifest file name `go-wasm-build` writes by default. */
export const DEFAULT_MANIFEST_NAME = 'go-wasm.json';

function isManifestFile(value: unknown): value is ManifestFile {
  return (
    isRecord(value) &&
    isString(value.name) &&
    isSafeInteger(value.bytes) &&
    isString(value.integrity) &&
    parseIntegrity(value.integrity) !== undefined
  );
}

export function isWasmManifest(value: unknown): value is WasmManifest {
  return (
    isRecord(value) &&
    isString(value.goVersion) &&
    isManifestFile(value.wasm) &&
    isManifestFile(value.wasmExec)
  );
}

const DIGESTS = { sha256: 'SHA-256', sha384: 'SHA-384', sha512: 'SHA-512' } as const;

type DigestName = keyof typeof DIGESTS;

function isDigestName(value: string): value is DigestName {
  return Object.hasOwn(DIGESTS, value);
}

interface Integrity {
  algorithm: DigestName;
  digest: string;
}

function parseIntegrity(integrity: string): Integrity | undefined {
  const separator = integrity.indexOf('-');
  const algorithm = integrity.slice(0, separator);
  const digest = integrity.slice(separator + 1);
  if (separator < 1 || digest === '' || !isDigestName(algorithm)) return undefined;
  return { algorithm, digest };
}

function toBase64(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

/** Returns the Subresource Integrity digest of `bytes`, for example `sha384-...`. */
export async function integrityOf(
  bytes: BufferSource,
  algorithm: DigestName = 'sha384',
): Promise<string> {
  const digest = await crypto.subtle.digest(DIGESTS[algorithm], bytes);
  return `${algorithm}-${toBase64(digest)}`;
}

/**
 * Throws a `GoIntegrityError` unless `bytes` match `integrity`, a Subresource Integrity value
 * with one `sha256-`, `sha384-` or `sha512-` digest.
 */
export async function assertIntegrity(bytes: BufferSource, integrity: string): Promise<void> {
  const parsed = parseIntegrity(integrity);
  if (parsed === undefined) {
    throw new GoIntegrityError(
      `Unsupported integrity value ${integrity}. Use sha256, sha384 or sha512.`,
    );
  }
  const actual = await integrityOf(bytes, parsed.algorithm);
  if (actual !== integrity) {
    throw new GoIntegrityError(
      `The module does not match its integrity digest: want ${integrity}, got ${actual}.`,
    );
  }
}
