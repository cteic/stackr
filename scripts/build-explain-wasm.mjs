// Builds the explain decoder, a Go module compiled to WebAssembly, into
// apps/web/public/wasm/explain/ for the /labs/explain page.
//
// The decoder is not published yet and CI has no Go toolchain, so this runs on
// a developer machine only. The output folder is gitignored: a 10 MB binary
// does not belong in git. Without it the page renders and says the decoder is
// unavailable.
//
// Writes three files:
// - explain.wasm, built with GOOS=js GOARCH=wasm -trimpath -ldflags='-s -w'
// - wasm_exec.js, copied from the same Go toolchain, so the two always match
// - go-wasm.json, the manifest the loader reads: the Go version, and each
//   file's size and Subresource Integrity digest (sha384)
//
// Usage:
//   EXPLAIN_DECODER_DIR=/path/to/decoder node scripts/build-explain-wasm.mjs
//
// EXPLAIN_DECODER_DIR (required) is the directory that holds the decoder's
// go.mod. EXPLAIN_DECODER_PACKAGE (optional) is its js/wasm entry point.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

export const OUT_DIR = new URL('../apps/web/public/wasm/explain/', import.meta.url).pathname;
export const WASM_NAME = 'explain.wasm';
export const WASM_EXEC_NAME = 'wasm_exec.js';
export const MANIFEST_NAME = 'go-wasm.json';
export const DEFAULT_PACKAGE = './cmd/plain-wasm';

/** The Subresource Integrity value of `bytes`: `sha384-<base64>`. */
export function integrityOf(bytes) {
  return `sha384-${createHash('sha384').update(bytes).digest('base64')}`;
}

/** One manifest entry, in the shape the loader's isWasmManifest accepts. */
export function describeFile(name, bytes) {
  return { name, bytes: bytes.length, integrity: integrityOf(bytes) };
}

/** The manifest the page reads before it loads anything else. */
export function createManifest(goVersion, wasmBytes, wasmExecBytes) {
  return {
    goVersion,
    wasm: describeFile(WASM_NAME, wasmBytes),
    wasmExec: describeFile(WASM_EXEC_NAME, wasmExecBytes),
  };
}

/** Go 1.24 moved wasm_exec.js from misc/wasm to lib/wasm. */
function findWasmExec(goRoot) {
  const candidates = [
    join(goRoot, 'lib', 'wasm', WASM_EXEC_NAME),
    join(goRoot, 'misc', 'wasm', WASM_EXEC_NAME),
  ];
  const found = candidates.find(path => existsSync(path));
  if (found === undefined) throw new Error(`no ${WASM_EXEC_NAME} under ${goRoot}`);
  return found;
}

function go(args, options = {}) {
  return execFileSync('go', args, { encoding: 'utf8', ...options }).trim();
}

function main() {
  const dir = process.env.EXPLAIN_DECODER_DIR;
  if (dir === undefined || dir.trim() === '') {
    console.error('Set EXPLAIN_DECODER_DIR to the directory that holds the decoder go.mod.');
    process.exit(2);
  }
  const decoderDir = resolve(dir);
  const goPackage = process.env.EXPLAIN_DECODER_PACKAGE ?? DEFAULT_PACKAGE;
  const wasmPath = join(OUT_DIR, WASM_NAME);
  const wasmExecPath = join(OUT_DIR, WASM_EXEC_NAME);

  mkdirSync(OUT_DIR, { recursive: true });
  const goVersion = go(['env', 'GOVERSION'], { cwd: decoderDir });
  const goRoot = go(['env', 'GOROOT'], { cwd: decoderDir });
  console.log(`building ${goPackage} in ${decoderDir} with ${goVersion}`);
  go(['build', '-trimpath', '-ldflags=-s -w', '-o', wasmPath, goPackage], {
    cwd: decoderDir,
    env: { ...process.env, GOOS: 'js', GOARCH: 'wasm' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  copyFileSync(findWasmExec(goRoot), wasmExecPath);

  const wasmBytes = readFileSync(wasmPath);
  const manifest = createManifest(goVersion, wasmBytes, readFileSync(wasmExecPath));
  writeFileSync(join(OUT_DIR, MANIFEST_NAME), `${JSON.stringify(manifest, null, 2)}\n`);

  const gzip = gzipSync(wasmBytes, { level: 9 }).length;
  const brotli = brotliCompressSync(wasmBytes, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
  }).length;
  console.log(
    `${WASM_NAME}: ${wasmBytes.length} bytes raw, ${gzip} gzip -9, ${brotli} brotli -q 11`,
  );
  console.log(`wrote ${join(OUT_DIR, MANIFEST_NAME)}`);
}

// Run only when invoked directly, so the helpers stay importable for tests.
if (process.argv[1] === new URL(import.meta.url).pathname) {
  main();
}
