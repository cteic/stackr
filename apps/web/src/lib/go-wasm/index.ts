/**
 * Vendored copy of @cteic/go-wasm 0.0.0 (MIT, see ./LICENSE), from
 * cteic/foundry packages/go-wasm/src at commit 8cb0089. The package is not on
 * npm yet, so the browser runtime files are copied here with three changes
 * only: import specifiers (`./x.ts` became `./x`), Prettier formatting, and a
 * local named `module` renamed to `wasmModule` for the Next lint rule. The
 * Node-only build and CLI files are left out: scripts/build-explain-wasm.mjs
 * does that job.
 *
 * To swap in the published package: add @cteic/go-wasm to apps/web, point the
 * imports of '@/lib/go-wasm' at it, and delete this directory.
 */
export { loadManifest, loadWasmExecScript, type LoadWasmExecScriptOptions } from './browser';
export {
  GoCallError,
  GoExitError,
  GoIntegrityError,
  GoRuntimeMissingError,
  GoVersionMismatchError,
  GoWasmError,
  loaderErrorCode,
} from './errors';
export {
  type Guard,
  isArrayOf,
  isBoolean,
  isNumber,
  isOneOf,
  isOptional,
  isRecord,
  isSafeInteger,
  isShape,
  isString,
  type Literal,
  type ReadyInfo,
  type Shape,
} from './guards';
export { assertImportsProvided, compileWasm, type WasmSource } from './instantiate';
export { type GoWasmModule, loadGoWasm, type LoadGoWasmOptions, type LoadTiming } from './loader';
export {
  createSharedGoWasm,
  createSharedResource,
  type SharedGoWasm,
  type SharedGoWasmOptions,
  type SharedResource,
  type SharedResourceOptions,
} from './shared';
export {
  assertIntegrity,
  DEFAULT_MANIFEST_NAME,
  integrityOf,
  isWasmManifest,
  type ManifestFile,
  type WasmManifest,
} from './manifest';
