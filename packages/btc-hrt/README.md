# @stackr/btc-hrt (vendored)

A copy of the browser half of `@cteic/btc-hrt` 0.1.0, kept here until that
package is on npm. It decodes a BOLT 11 invoice or a raw Bitcoin transaction
with a Go WebAssembly module and checks the result with `isExplainResult`.

- Source: `cteic/btc-hrt`, `npm/src`, commit
  `efe45f744fa209c4e159fc5e9a18128b7089f504` (release-prep, unpublished).
- Licence: MIT, in `LICENSE` and `NOTICE`.
- Copied unchanged apart from formatting and dropped comments: `amount.ts`, `decoder.ts`,
  `errors.ts`, `result.ts`, `shared.ts`.
- Changed: `assets.ts` drops `assetUrls()`, and `browser.ts` requires
  `baseUrl`. The upstream default resolves the module with
  `new URL('../wasm/btc-hrt.wasm', import.meta.url)`, which makes webpack look
  for a 10.8 MB file this copy does not carry. Stackr always serves the files
  from `public/wasm/btc-hrt/` and passes `baseUrl`.
- Changed: `index.ts` drops the module-level `explain`, `load` and `close`.
  They use a decoder with no `baseUrl`, so they always fail in this copy. Call
  `createBtcHrt({ baseUrl })` instead.
- Left out: `node.ts`, `cli.ts` and the tests, which stay upstream.

The expanded WebAssembly files are not in git. `scripts/fetch-explain-decoder.mjs`
copies them into `apps/web/public/wasm/btc-hrt/`.

Consumers import it as `@cteic/btc-hrt` through a workspace alias, so moving to
the published package changes no import. Delete this folder when it lands.

## Web build

`decoder.tgz` contains the Go 1.27.4 browser build from the source revision above,
its runtime, integrity manifest and licences. To reproduce the payload, run
`node scripts/build-wasm.ts` in the upstream npm directory and archive
`package/{package.json,LICENSE,NOTICE,wasm}` with gzip. Review the build and
update the SHA-256 pin in `scripts/fetch-explain-decoder.mjs` together.
The web build and dev server run the installer, as does the root unit test
command. The installer checks the archive before extraction and verifies
the runtime and module against the manifest before replacing public assets.
