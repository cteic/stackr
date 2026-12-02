/** Base class for every error this package throws, so a caller can catch them all. */
export class GoWasmError extends Error {
  override name = 'GoWasmError';
}

/** `globalThis.Go` is missing: load `wasm_exec.js` before calling `loadGoWasm`. */
export class GoRuntimeMissingError extends GoWasmError {
  override name = 'GoRuntimeMissingError';

  constructor() {
    super(
      'globalThis.Go is not defined. Load the wasm_exec.js from the Go toolchain that built the module first.',
    );
  }
}

/**
 * The module and `wasm_exec.js` come from different Go releases. They share no version
 * string, so the loader checks the imports the module needs and the version the Go side
 * reports in its ready call.
 */
export class GoVersionMismatchError extends GoWasmError {
  override name = 'GoVersionMismatchError';
}

/** The module's bytes do not match the integrity digest from its manifest. */
export class GoIntegrityError extends GoWasmError {
  override name = 'GoIntegrityError';
}

/** The Go program exited, or never signalled ready in time. */
export class GoExitError extends GoWasmError {
  override name = 'GoExitError';
}

/**
 * A call into Go failed. `code` is the Go side's error code, or a loader code. `detail` is
 * the Go side's own message, without the code. `message` is `${code}: ${detail}`.
 */
export class GoCallError extends GoWasmError {
  override name = 'GoCallError';
  readonly code: string;
  readonly detail: string;

  constructor(code: string, detail: string) {
    super(`${code}: ${detail}`);
    this.code = code;
    this.detail = detail;
  }
}

/** Loader codes for a `GoCallError` that did not come from Go. */
export const loaderErrorCode = {
  notFound: 'not_found',
  badResult: 'bad_result',
  closed: 'closed',
} as const;
