/**
 * Where the WebAssembly files sit inside this package. Each URL is a literal
 * `new URL('...', import.meta.url)`, the form Vite, webpack and Turbopack recognise, so a
 * bundler copies the file and rewrites the URL. A framework that serves files from
 * `public/` instead runs `btc-hrt-assets copy <dir>` and passes `baseUrl`.
 */

/** File names of the assets, as the manifest records them. */
export const assetNames = {
  wasm: 'btc-hrt.wasm',
  wasmExec: 'wasm_exec.js',
  manifest: 'go-wasm.json',
  sizes: 'sizes.json',
  licenses: 'THIRD_PARTY_LICENSES.txt',
} as const;
