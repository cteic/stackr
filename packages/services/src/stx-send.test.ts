import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  assertStxTransferFee,
  broadcastStxTx,
  fetchStxAccountNonce,
  fetchStxTransferFeeRate,
  quoteStxSend,
  STX_MIN_TRANSFER_FEE_MICRO_STX,
} from './stx-send.js';

const STX_ADDRESS = 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7';
const TXID_HEX = '75ddabb27b8845f5247975c8a5ba7c6f336c4570708ebe230caf6db5217ae858';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(response: Response) {
  const fn = vi.fn(() => Promise.resolve(response));
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('fetchStxAccountNonce', () => {
  it('returns possible_next_nonce as bigint from Hiro', async () => {
    const fetchMock = stubFetch(
      Response.json({
        last_mempool_tx_nonce: 41,
        last_executed_tx_nonce: 41,
        possible_next_nonce: 42,
        detected_missing_nonces: [],
      })
    );

    await expect(fetchStxAccountNonce(STX_ADDRESS)).resolves.toBe(42n);
    expect(fetchMock).toHaveBeenCalledWith(
      `https://api.hiro.so/extended/v1/address/${encodeURIComponent(STX_ADDRESS)}/nonces`
    );
  });

  it('rejects invalid STX addresses before fetching', async () => {
    const fetchMock = stubFetch(Response.json({ possible_next_nonce: 0 }));
    await expect(fetchStxAccountNonce('not-an-stx-address')).rejects.toThrow(/Invalid address/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects on HTTP error or malformed payload', async () => {
    stubFetch(new Response('', { status: 503, statusText: 'Service Unavailable' }));
    await expect(fetchStxAccountNonce(STX_ADDRESS)).rejects.toThrow(
      'Failed to fetch STX account nonce: 503 Service Unavailable'
    );

    stubFetch(Response.json({ possible_next_nonce: -1 }));
    await expect(fetchStxAccountNonce(STX_ADDRESS)).rejects.toThrow(/failed validation/);
  });
});

describe('fetchStxTransferFeeRate', () => {
  it('enforces the 180 microSTX minimum floor when Hiro returns a smaller estimate', async () => {
    const fetchMock = stubFetch(Response.json(1));
    await expect(fetchStxTransferFeeRate()).resolves.toBe(STX_MIN_TRANSFER_FEE_MICRO_STX);
    expect(STX_MIN_TRANSFER_FEE_MICRO_STX).toBe(180n);
    expect(fetchMock).toHaveBeenCalledWith('https://api.hiro.so/v2/fees/transfer');
  });

  it('returns the Hiro estimate when above the minimum floor', async () => {
    stubFetch(new Response('450'));
    await expect(fetchStxTransferFeeRate()).resolves.toBe(81_000n);
  });

  it('rejects on HTTP error or non-numeric response', async () => {
    stubFetch(new Response('', { status: 500, statusText: 'Internal Server Error' }));
    await expect(fetchStxTransferFeeRate()).rejects.toThrow(
      'Failed to fetch STX transfer fee rate: 500 Internal Server Error'
    );

    stubFetch(new Response('not-a-number'));
    await expect(fetchStxTransferFeeRate()).rejects.toThrow(/failed validation/);
  });
});

describe('broadcastStxTx', () => {
  it('POSTs raw transaction bytes as application/octet-stream and strips JSON quotes', async () => {
    const fetchMock = stubFetch(new Response(`"0x${TXID_HEX}"`, { status: 200 }));

    const result = await broadcastStxTx('0x0001deadbeef');
    expect(result).toEqual({ txid: `0x${TXID_HEX}` });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.hiro.so/v2/transactions');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'content-type': 'application/octet-stream' });
    expect(init.body).toEqual(new Uint8Array([0x00, 0x01, 0xde, 0xad, 0xbe, 0xef]));
  });

  it('accepts an unquoted 64-hex txid response', async () => {
    stubFetch(new Response(`${TXID_HEX}\n`, { status: 200 }));
    await expect(broadcastStxTx('deadbeef')).resolves.toEqual({ txid: TXID_HEX });
  });

  it('rejects malformed signed tx hex before fetching', async () => {
    const fetchMock = stubFetch(new Response(`"${TXID_HEX}"`));
    await expect(broadcastStxTx('xyz')).rejects.toThrow(/Invalid signed STX transaction hex/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('throws with upstream details on broadcast failure', async () => {
    stubFetch(
      new Response('{"error":"transaction rejected","reason":"BadNonce"}', {
        status: 400,
        statusText: 'Bad Request',
      })
    );
    await expect(broadcastStxTx('deadbeef')).rejects.toThrow(
      'Failed to broadcast STX transaction: 400 Bad Request — {"error":"transaction rejected","reason":"BadNonce"}'
    );
  });

  it('rejects when Hiro returns a non-txid body', async () => {
    stubFetch(new Response('"not-a-txid"', { status: 200 }));
    await expect(broadcastStxTx('deadbeef')).rejects.toThrow(/failed validation/);
  });
});

describe('quoteStxSend', () => {
  it('quotes fee and total debit', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('2'))
    );
    await expect(quoteStxSend({ amountMicroStx: 1_000_000n })).resolves.toEqual({
      amountMicroStx: 1_000_000n,
      feeMicroStx: 360n,
      totalDebitMicroStx: 1_000_360n,
    });
  });

  it('refuses a fee above the 1 STX cap or above half the amount', () => {
    expect(() => assertStxTransferFee(100_000_000n, 1_000_001n)).toThrow(/safety cap/);
    expect(() => assertStxTransferFee(300n, 180n)).toThrow(/more than half/);
    expect(() => assertStxTransferFee(1_000_000n, 180n)).not.toThrow();
  });
});
