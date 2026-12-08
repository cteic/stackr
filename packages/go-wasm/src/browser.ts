import { GoRuntimeMissingError, GoWasmError } from './errors.ts';
import { isWasmManifest, type WasmManifest } from './manifest.ts';

export interface LoadWasmExecScriptOptions {
  /** Subresource Integrity digest, such as `manifest.wasmExec.integrity`. */
  integrity?: string;
}

/**
 * Loads `wasm_exec.js` with a script tag and resolves once `globalThis.Go` exists. Serve
 * the copy from the toolchain that built the module: `$(go env GOROOT)/lib/wasm/wasm_exec.js`.
 */
export async function loadWasmExecScript(
  url: string,
  options: LoadWasmExecScriptOptions = {},
): Promise<void> {
  if (typeof Reflect.get(globalThis, 'Go') === 'function') return;
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    if (options.integrity !== undefined) {
      script.integrity = options.integrity;
      script.crossOrigin = 'anonymous';
    }
    script.src = url;
    script.addEventListener('load', () => {
      resolve();
    });
    script.addEventListener('error', () => {
      reject(new Error(`Could not load ${url}`));
    });
    document.head.append(script);
  });
  if (typeof Reflect.get(globalThis, 'Go') !== 'function') throw new GoRuntimeMissingError();
}

/**
 * Fetches and checks the manifest `go-wasm-build` wrote. Pass `goVersion` as
 * `expectedGoVersion`, and the digests as `integrity`. File names in it are relative to
 * the manifest's URL.
 */
export async function loadManifest(
  url: string | URL,
  fetchManifest: typeof fetch = fetch,
): Promise<WasmManifest> {
  const response = await fetchManifest(url);
  if (!response.ok) {
    throw new GoWasmError(`Fetching ${String(url)} failed: HTTP ${String(response.status)}`);
  }
  const manifest: unknown = await response.json();
  if (!isWasmManifest(manifest)) {
    throw new GoWasmError(`${String(url)} is not a go-wasm-build manifest.`);
  }
  return manifest;
}
