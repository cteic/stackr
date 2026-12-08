# @stackr/go-wasm (vendored)

A copy of the browser half of `@cteic/go-wasm` 1.0.0, kept here until that
package is on npm. It loads a Go WebAssembly module, checks its integrity and
validates every value that crosses the call boundary.

- Source: `cteic/foundry`, `packages/go-wasm/src`, commit
  `713d08a1efb60002a66816fc8e596d13a29411d2` (dev, 2026-12-08).
- Licence: MIT, in `LICENSE`.
- Copied: `browser.ts`, `errors.ts`, `guards.ts`, `instantiate.ts`,
  `loader.ts`, `manifest.ts` unchanged apart from formatting.
- Left out: `shared.ts`, `node.ts`, `build.ts`, `cli.ts` and the tests, which
  stay upstream. `index.ts` drops the `shared.ts` exports.

Consumers import it as `@cteic/go-wasm` through a workspace alias, so moving to
the published package changes no import. Delete this folder when it lands.
