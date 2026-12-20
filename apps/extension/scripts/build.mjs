import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

import { buildManifest } from './manifest.mjs';

/**
 * Production build into `dist/`. `--dev` builds into `dist-dev/` with a
 * manifest that also runs on http://localhost and http://127.0.0.1, for local
 * dapps and the extension E2E check. Never load `dist-dev/` as a release.
 */
const dev = process.argv.includes('--dev');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, dev ? 'dist-dev' : 'dist');
rmSync(dist, { recursive: true, force: true });
const iconsDir = resolve(dist, 'icons');
mkdirSync(iconsDir, { recursive: true });

const common = {
  bundle: true,
  sourcemap: false,
  minify: true,
  target: 'chrome120',
  platform: 'browser',
  define: {
    'process.env.NODE_ENV': '"production"',
    // Optional Solana RPC endpoint. It is inlined into the bundle, so it must
    // never carry a key; the app ignores a URL with a query or credentials.
    __STACKR_SOLANA_RPC_URL__: JSON.stringify(process.env.STACKR_SOLANA_RPC_URL ?? ''),
  },
};

await Promise.all([
  build({
    ...common,
    entryPoints: [resolve(root, 'src/background/index.ts')],
    outfile: resolve(dist, 'background.js'),
    format: 'esm',
  }),
  build({
    ...common,
    entryPoints: [resolve(root, 'src/content/index.ts')],
    outfile: resolve(dist, 'content.js'),
    format: 'iife',
  }),
  build({
    ...common,
    entryPoints: [resolve(root, 'src/inpage/index.ts')],
    outfile: resolve(dist, 'inpage.js'),
    format: 'iife',
  }),
  build({
    ...common,
    entryPoints: [resolve(root, 'src/popup/index.tsx')],
    outfile: resolve(dist, 'popup.js'),
    format: 'esm',
  }),
]);

const manifest = JSON.parse(readFileSync(resolve(root, 'manifest.json'), 'utf8'));
writeFileSync(
  resolve(dist, 'manifest.json'),
  `${JSON.stringify(buildManifest(manifest, { dev }), null, 2)}\n`
);
copyFileSync(resolve(root, 'popup.html'), resolve(dist, 'popup.html'));

for (const size of [16, 48, 128]) {
  copyFileSync(resolve(root, `icons/icon-${size}.png`), resolve(iconsDir, `icon-${size}.png`));
}

console.log(`Built Stackr MV3 extension into apps/extension/${dev ? 'dist-dev' : 'dist'}`);
