/**
 * The Explain decoder for this tab: one Go WebAssembly module, loaded from
 * this site's own `/wasm/btc-hrt/` the first time the Explain page asks for
 * it, and kept until the tab closes. Every file is checked against the sha384
 * digests in its manifest.
 *
 * The files are not deployed yet: CI cannot build them, and they arrive with
 * the @cteic/btc-hrt package once it is published. A missing manifest is an
 * expected state, not a failure, so it rejects with DecoderUnavailableError
 * and the page says so instead of showing an error.
 */
import { BtcHrtError, createBtcHrt, type Decoder, type LoadedDecoder } from '@cteic/btc-hrt';

/** Where scripts/fetch-explain-decoder.mjs puts the files, under apps/web/public. */
export const DECODER_BASE_URL = '/wasm/btc-hrt/';

/** The global the Go side registers explain() on. One per decoder per page. */
export const DECODER_NAMESPACE = 'btcHrt';

/** The decoder's files are not on this site. */
export class DecoderUnavailableError extends Error {
  override name = 'DecoderUnavailableError';
}

/**
 * Wraps fetch so a missing manifest is told apart from a broken one. The
 * first file the decoder fetches is its manifest: a 404 there means the
 * files were never deployed.
 */
export function manifestAwareFetch(fetchImpl: typeof fetch): typeof fetch {
  return async (input, init) => {
    const response = await fetchImpl(input, init);
    const url = input instanceof Request ? input.url : String(input);
    if (response.status === 404 && url.endsWith('go-wasm.json')) {
      throw new DecoderUnavailableError('The decoder files are not on this site.');
    }
    return response;
  };
}

/** True when a load failed only because the files are absent. */
export function isUnavailable(error: unknown): boolean {
  if (error instanceof DecoderUnavailableError) return true;
  return error instanceof BtcHrtError && error.cause instanceof DecoderUnavailableError;
}

export function createExplainDecoder(fetchImpl: typeof fetch): Decoder {
  return createBtcHrt({
    baseUrl: DECODER_BASE_URL,
    namespace: DECODER_NAMESPACE,
    fetch: manifestAwareFetch(fetchImpl),
  });
}

let tabDecoder: Decoder | undefined;

/** Loads the tab's decoder, or returns the one already loaded. A failed load is retried next call. */
export function loadExplainDecoder(): Promise<LoadedDecoder> {
  tabDecoder ??= createExplainDecoder((input, init) => fetch(input, init));
  return tabDecoder.load();
}
