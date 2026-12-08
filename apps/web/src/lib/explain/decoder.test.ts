import { describe, expect, it, vi } from 'vitest';
import { BtcHrtError } from '@cteic/btc-hrt';
import {
  DecoderUnavailableError,
  createExplainDecoder,
  isUnavailable,
  manifestAwareFetch,
} from './decoder';

function respond(status: number, body = '{}'): typeof fetch {
  return vi.fn<typeof fetch>(() => Promise.resolve(new Response(body, { status })));
}

describe('manifestAwareFetch', () => {
  it('turns a missing manifest into DecoderUnavailableError', async () => {
    const fetchImpl = manifestAwareFetch(respond(404));

    await expect(fetchImpl('/wasm/btc-hrt/go-wasm.json')).rejects.toBeInstanceOf(
      DecoderUnavailableError,
    );
  });

  it('passes other responses through, including a 404 for another file', async () => {
    const fetchImpl = manifestAwareFetch(respond(404));

    expect((await fetchImpl('/wasm/btc-hrt/btc-hrt.wasm')).status).toBe(404);
  });

  it('passes a found manifest through', async () => {
    const fetchImpl = manifestAwareFetch(respond(200));

    expect((await fetchImpl(new Request('https://stackr.ie/wasm/btc-hrt/go-wasm.json'))).ok).toBe(
      true,
    );
  });
});

describe('isUnavailable', () => {
  it('recognises the error directly and as the cause of a load failure', () => {
    const missing = new DecoderUnavailableError('missing');

    expect(isUnavailable(missing)).toBe(true);
    expect(isUnavailable(new BtcHrtError('load_failed', 'x', { cause: missing }))).toBe(true);
  });

  it('treats any other failure as a real failure', () => {
    expect(isUnavailable(new BtcHrtError('load_failed', 'bad digest'))).toBe(false);
    expect(isUnavailable(new Error('boom'))).toBe(false);
  });
});

describe('createExplainDecoder', () => {
  it('reports unavailable when the site has no decoder files', async () => {
    const fetchImpl = respond(404);
    const decoder = createExplainDecoder(fetchImpl);

    const failure: unknown = await decoder.load().catch((error: unknown) => error);

    expect(isUnavailable(failure)).toBe(true);
    expect(fetchImpl).toHaveBeenCalledWith(
      new URL('http://localhost:3000/wasm/btc-hrt/go-wasm.json'),
      undefined,
    );
  });

  it('reports a real failure when the manifest is not a manifest', async () => {
    const decoder = createExplainDecoder(respond(200, '{"not":"a manifest"}'));

    const failure: unknown = await decoder.load().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(BtcHrtError);
    expect(isUnavailable(failure)).toBe(false);
  });
});
