/**
 * Loads the explain decoder: its manifest, the matching wasm_exec.js, then the
 * Go module itself. Every URL is on this page's origin, and both files are
 * checked against the sha384 digests in the manifest.
 *
 * The decoder is not deployed yet (CI cannot build it), so a missing manifest
 * is an expected state, not an error: openDecoder rejects with
 * DecoderUnavailableError and the page says so.
 */
import {
  createSharedResource,
  isWasmManifest,
  loadGoWasm,
  loadWasmExecScript,
  type GoWasmModule,
  type WasmManifest,
} from '@/lib/go-wasm';

/** Where scripts/build-explain-wasm.mjs writes its output, under apps/web/public. */
export const DECODER_BASE_URL = '/wasm/explain/';
export const MANIFEST_URL = `${DECODER_BASE_URL}go-wasm.json`;

/** The global the Go side registers explain() on. */
export const DECODER_NAMESPACE = 'stackrExplain';

/**
 * How long the decoder stays loaded after the page unmounts. A revisit inside
 * this window reuses it; after it, the Go runtime and its memory are freed.
 */
export const DECODER_IDLE_CLOSE_MS = 5 * 60 * 1000;

/** The decoder is not on this site: the build output was never deployed. */
export class DecoderUnavailableError extends Error {
  override name = 'DecoderUnavailableError';
}

export interface Decoder {
  module: GoWasmModule;
  manifest: WasmManifest;
}

export interface DecoderDeps {
  fetch: typeof fetch;
  loadScript: typeof loadWasmExecScript;
  load: typeof loadGoWasm;
}

/** Fetches and checks the manifest. Any miss means the decoder is unavailable. */
export async function fetchManifest(fetchImpl: typeof fetch): Promise<WasmManifest> {
  let response: Response;
  try {
    response = await fetchImpl(MANIFEST_URL, { cache: 'no-cache' });
  } catch {
    throw new DecoderUnavailableError('The decoder manifest could not be fetched.');
  }
  if (!response.ok) {
    throw new DecoderUnavailableError(`The decoder manifest returned HTTP ${response.status}.`);
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new DecoderUnavailableError('The decoder manifest is not JSON.');
  }
  if (!isWasmManifest(body)) {
    throw new DecoderUnavailableError('The decoder manifest is not in the expected shape.');
  }
  return body;
}

export async function openDecoder(deps: DecoderDeps): Promise<Decoder> {
  const manifest = await fetchManifest(deps.fetch);
  await deps.loadScript(`${DECODER_BASE_URL}${manifest.wasmExec.name}`, {
    integrity: manifest.wasmExec.integrity,
  });
  const wasmModule = await deps.load({
    // fetch checks the digest itself and keeps streaming compile.
    source: deps.fetch(`${DECODER_BASE_URL}${manifest.wasm.name}`, {
      integrity: manifest.wasm.integrity,
    }),
    namespace: DECODER_NAMESPACE,
    expectedGoVersion: manifest.goVersion,
    readyTimeoutMs: 30_000,
  });
  return { module: wasmModule, manifest };
}

/**
 * One decoder for the whole tab. React StrictMode's mount, unmount and mount
 * shares one load, and so does a revisit within DECODER_IDLE_CLOSE_MS.
 */
export const sharedDecoder = createSharedResource<Decoder>({
  open: () =>
    openDecoder({
      fetch: (input, init) => fetch(input, init),
      loadScript: loadWasmExecScript,
      load: loadGoWasm,
    }),
  close: decoder => decoder.module.close(),
  closeDelayMs: DECODER_IDLE_CLOSE_MS,
});
