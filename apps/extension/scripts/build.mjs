import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSolanaRpcUrl } from '@stackr/services';
import { build } from 'esbuild';

import { buildManifest, esbuildTarget } from './manifest.mjs';

/**
 * Production build into `dist/`. `--dev` builds into `dist-dev/` with a
 * manifest that also runs on http://localhost and http://127.0.0.1, for local
 * dapps and the extension E2E check. Never load `dist-dev/` as a release.
 */
const dev = process.argv.includes('--dev');

// The Solana RPC URL is inlined into a public bundle, so only a keyless, bare
// https origin may be set. Anything else stops the build before it ships a key.
const solanaRpc = checkSolanaRpcUrl(process.env.STACKR_SOLANA_RPC_URL);
if (!solanaRpc.ok) {
  console.error(`STACKR_SOLANA_RPC_URL refused: ${solanaRpc.error}`);
  process.exit(1);
}
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, dev ? 'dist-dev' : 'dist');
rmSync(dist, { recursive: true, force: true });
const iconsDir = resolve(dist, 'icons');
mkdirSync(iconsDir, { recursive: true });

const manifest = JSON.parse(readFileSync(resolve(root, 'manifest.json'), 'utf8'));

const common = {
  bundle: true,
  sourcemap: false,
  minify: true,
  target: esbuildTarget(manifest),
  platform: 'browser',
  define: {
    'process.env.NODE_ENV': '"production"',
    // Optional keyless Solana RPC origin, checked above.
    __STACKR_SOLANA_RPC_URL__: JSON.stringify(solanaRpc.url ?? ''),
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

writeFileSync(
  resolve(dist, 'manifest.json'),
  `${JSON.stringify(buildManifest(manifest, { dev }), null, 2)}\n`
);
copyFileSync(resolve(root, 'popup.html'), resolve(dist, 'popup.html'));

for (const size of [16, 48, 128]) {
  copyFileSync(resolve(root, `icons/icon-${size}.png`), resolve(iconsDir, `icon-${size}.png`));
}

console.log(`Built Stackr MV3 extension into apps/extension/${dev ? 'dist-dev' : 'dist'}`);
