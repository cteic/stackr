import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

import { BACKGROUND_COLOR, renderAsset } from '../../mobile/scripts/generate-brand-assets.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, 'dist');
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

copyFileSync(resolve(root, 'manifest.json'), resolve(dist, 'manifest.json'));
copyFileSync(resolve(root, 'popup.html'), resolve(dist, 'popup.html'));

for (const size of [16, 48, 128]) {
  const png = renderAsset({
    file: `icon-${size}.png`,
    size,
    alpha: true,
    background: BACKGROUND_COLOR,
    backgroundRadius: 0.1875,
    markRatio: 0.78,
  });
  writeFileSync(resolve(iconsDir, `icon-${size}.png`), png);
}

console.log('Built Stackr MV3 extension into apps/extension/dist');
