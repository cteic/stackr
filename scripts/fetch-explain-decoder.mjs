import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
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

export function sha384Integrity(bytes) {
  return `sha384-${createHash('sha384').update(bytes).digest('base64')}`;
}

export function verifyFiles(dir, manifest) {
  for (const file of [manifest.wasm, manifest.wasmExec]) {
    const actual = sha384Integrity(readFileSync(join(dir, file.name)));
    if (actual !== file.integrity) {
      throw new Error(`${file.name} does not match its manifest digest.`);
    }
  }
}

export function filesToCopy(manifest) {
  return [manifest.wasm.name, manifest.wasmExec.name, MANIFEST_NAME, LICENCE_NAME];
}

export function installFiles(wasmDir, manifest, publicDir) {
  const staging = `${publicDir}.staging`;
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  try {
    for (const name of filesToCopy(manifest)) {
      copyFileSync(join(wasmDir, name), join(staging, name));
    }
  } catch (error) {
    rmSync(staging, { recursive: true, force: true });
    throw error;
  }
  rmSync(publicDir, { recursive: true, force: true });
  renameSync(staging, publicDir);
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

const BUNDLED_TARBALL = join(ROOT, 'packages/btc-hrt/decoder.tgz');
const PINNED_SHA256 = '3c1ba8438d67971e35d56e7a253f3749ebb73c902c5ae9af191712366f07ace0';

function main(argv) {
  const [tarballArg] = argv;
  const tarball = tarballArg === undefined ? BUNDLED_TARBALL : resolve(tarballArg);
  if (
    tarball === BUNDLED_TARBALL &&
    createHash('sha256').update(readFileSync(BUNDLED_TARBALL)).digest('hex') !== PINNED_SHA256
  ) {
    throw new Error('Bundled decoder checksum mismatch.');
  }
  if (!existsSync(tarball)) throw new Error(`${tarball} does not exist.`);

  const { packageDir, version } = unpack(tarball);
  const wasmDir = join(packageDir, 'wasm');
  const manifest = parseManifest(readFileSync(join(wasmDir, MANIFEST_NAME), 'utf8'));
  verifyFiles(wasmDir, manifest);

  installFiles(wasmDir, manifest, PUBLIC_DIR);
  console.log(
    `Copied ${PACKAGE_NAME} ${version} (${manifest.goVersion}) into ${PUBLIC_DIR}. Digests verified.`
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
