import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, 'dist');
mkdirSync(dist, { recursive: true });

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

console.log('Built Stackr MV3 extension into apps/extension/dist');
