// Puts the Explain decoder's WebAssembly files where /labs/explain loads them.
//
// The decoder ships in the @cteic/btc-hrt npm package, which is not published
// yet. Until it is, build and pack it yourself, then point this script at the
// tarball:
//
//   node scripts/fetch-explain-decoder.mjs path/to/cteic-btc-hrt-0.1.0.tgz
//
// The script unpacks the tarball into `.explain-decoder/` (gitignored), checks
// the module and wasm_exec.js against the sha384 digests in the package's
// manifest, and copies the files into `apps/web/public/wasm/btc-hrt/`
// (gitignored). Without these files the page says the decoder is unavailable,
// which is the state in CI and production until the package is on npm.
//
// Once it is published, this script becomes the package's own command:
// `btc-hrt-assets copy apps/web/public/wasm/btc-hrt`.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
export const UNPACK_DIR = join(ROOT, '.explain-decoder');
export const PUBLIC_DIR = join(ROOT, 'apps/web/public/wasm/btc-hrt');
export const PACKAGE_NAME = '@cteic/btc-hrt';
export const MANIFEST_NAME = 'go-wasm.json';
const LICENCE_NAME = 'THIRD_PARTY_LICENSES.txt';

function isManifestFile(value) {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof value.name === 'string' &&
    /^[\w.-]+$/.test(value.name) &&
    typeof value.integrity === 'string' &&
    value.integrity.startsWith('sha384-')
  );
}

/** Checks the manifest's shape. File names must be plain names, never paths. */
export function parseManifest(text) {
  const manifest = JSON.parse(text);
  if (
    typeof manifest !== 'object' ||
    manifest === null ||
    typeof manifest.goVersion !== 'string' ||
    !isManifestFile(manifest.wasm) ||
    !isManifestFile(manifest.wasmExec)
  ) {
    throw new Error(`${MANIFEST_NAME} is not a go-wasm-build manifest.`);
  }
  return manifest;
}

/** The Subresource Integrity value of some bytes, as the manifest records it. */
export function sha384Integrity(bytes) {
  return `sha384-${createHash('sha384').update(bytes).digest('base64')}`;
}

/** Throws unless every file the manifest names in dir matches its digest. */
export function verifyFiles(dir, manifest) {
  for (const file of [manifest.wasm, manifest.wasmExec]) {
    const actual = sha384Integrity(readFileSync(join(dir, file.name)));
    if (actual !== file.integrity) {
      throw new Error(`${file.name} does not match its manifest digest.`);
    }
  }
}

/** The files to copy: the two the manifest names, the manifest and the licences. */
export function filesToCopy(manifest) {
  return [manifest.wasm.name, manifest.wasmExec.name, MANIFEST_NAME, LICENCE_NAME];
}

function unpack(tarball) {
  rmSync(UNPACK_DIR, { recursive: true, force: true });
  mkdirSync(UNPACK_DIR, { recursive: true });
  const result = spawnSync('tar', ['-xzf', tarball, '-C', UNPACK_DIR], { stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`Could not unpack ${tarball}.`);
  const packageDir = join(UNPACK_DIR, 'package');
  const meta = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'));
  if (meta.name !== PACKAGE_NAME) {
    throw new Error(`${tarball} is ${meta.name}, not ${PACKAGE_NAME}.`);
  }
  return { packageDir, version: meta.version };
}

function main(argv) {
  const [tarballArg] = argv;
  if (tarballArg === undefined) {
    console.error('Usage: node scripts/fetch-explain-decoder.mjs <cteic-btc-hrt-x.y.z.tgz>');
    process.exit(2);
  }
  const tarball = resolve(tarballArg);
  if (!existsSync(tarball)) throw new Error(`${tarball} does not exist.`);

  const { packageDir, version } = unpack(tarball);
  const wasmDir = join(packageDir, 'wasm');
  const manifest = parseManifest(readFileSync(join(wasmDir, MANIFEST_NAME), 'utf8'));
  verifyFiles(wasmDir, manifest);

  rmSync(PUBLIC_DIR, { recursive: true, force: true });
  mkdirSync(PUBLIC_DIR, { recursive: true });
  for (const name of filesToCopy(manifest)) {
    copyFileSync(join(wasmDir, name), join(PUBLIC_DIR, name));
  }
  console.log(
    `Copied ${PACKAGE_NAME} ${version} (${manifest.goVersion}) into ${PUBLIC_DIR}. Digests verified.`,
  );
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
