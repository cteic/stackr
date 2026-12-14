import { BtcHrtError, createBtcHrt, type Decoder, type LoadedDecoder } from '@cteic/btc-hrt';

export const DECODER_BASE_URL = '/wasm/btc-hrt/';

export const DECODER_NAMESPACE = 'btcHrt';

export class DecoderUnavailableError extends Error {
  override name = 'DecoderUnavailableError';
}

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

export function loadExplainDecoder(): Promise<LoadedDecoder> {
  tabDecoder ??= createExplainDecoder((input, init) => fetch(input, init));
  return tabDecoder.load();
}
