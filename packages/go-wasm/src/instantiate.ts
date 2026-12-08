import { GoVersionMismatchError } from './errors.ts';
import { assertIntegrity } from './manifest.ts';

/** Where the module comes from: a fetch response, a promise of one, or the bytes. */
export type WasmSource = Response | PromiseLike<Response> | BufferSource;

const WASM_MIME_TYPE = 'application/wasm';

/**
 * Compiles a module from `source`. A `Response` served as `application/wasm` compiles
 * while it downloads. Any other `Response` falls back to buffering, because
 * `compileStreaming` rejects a wrong MIME type with a TypeError, and many static hosts
 * and dev servers serve `.wasm` as `application/octet-stream`.
 */
export async function compileWasm(
  source: WasmSource,
  integrity?: string,
): Promise<WebAssembly.Module> {
  if (integrity !== undefined) return compileVerified(source, integrity);
  if (!isResponseLike(source)) return WebAssembly.compile(source);
  const response = await fetched(source);
  const isStreamable =
    typeof WebAssembly.compileStreaming === 'function' &&
    response.headers.get('content-type')?.split(';')[0]?.trim() === WASM_MIME_TYPE;
  if (!isStreamable) return WebAssembly.compile(await response.arrayBuffer());
  // The body can be read only once, so keep a copy for the fallback.
  const fallback = response.clone();
  try {
    return await WebAssembly.compileStreaming(response);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    return WebAssembly.compile(await fallback.arrayBuffer());
  }
}

async function fetched(source: Response | PromiseLike<Response>): Promise<Response> {
  const response = await source;
  if (!response.ok) {
    throw new Error(`Fetching the WebAssembly module failed: HTTP ${String(response.status)}`);
  }
  return response;
}

/**
 * Buffers the whole module, checks its digest, then compiles it. Checking in the loader
 * gives up streaming compile. To keep it, pass `fetch(url, { integrity })` as the source
 * instead, and the browser checks the digest itself.
 */
async function compileVerified(source: WasmSource, integrity: string): Promise<WebAssembly.Module> {
  const bytes = isResponseLike(source)
    ? await (await fetched(source)).arrayBuffer()
    : copyBytes(source);
  await assertIntegrity(bytes, integrity);
  return WebAssembly.compile(bytes);
}

function copyBytes(source: BufferSource): Uint8Array<ArrayBuffer> {
  const view = ArrayBuffer.isView(source)
    ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength)
    : new Uint8Array(source);
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy;
}

/**
 * Fails when the module imports something `wasm_exec.js` does not provide. That is what a
 * module built by one Go release and run with another release's `wasm_exec.js` looks
 * like: Go 1.21 renamed the import namespace from `go` to `gojs`, for example.
 */
export function assertImportsProvided(module: WebAssembly.Module, imports: WebAssembly.Imports) {
  const missing = WebAssembly.Module.imports(module)
    .filter(entry => {
      const namespace = imports[entry.module];
      return namespace === undefined || !(entry.name in namespace);
    })
    .map(entry => `${entry.module}.${entry.name}`);
  if (missing.length > 0) {
    throw new GoVersionMismatchError(
      `The module needs imports that wasm_exec.js does not provide: ${missing.join(', ')}. ` +
        'Use the wasm_exec.js from the Go toolchain that built the module.',
    );
  }
}

// Duck-typed, so a Response from another realm (an iframe, a polyfill) still counts.
function isResponseLike(source: WasmSource): source is Response | PromiseLike<Response> {
  if (typeof source !== 'object') return false;
  if ('then' in source && typeof source.then === 'function') return true;
  return 'arrayBuffer' in source && typeof source.arrayBuffer === 'function' && 'headers' in source;
}
