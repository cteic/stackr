import { afterEach, describe, expect, it, vi } from 'vitest';

import { solanaPublicRpcUrl } from './sol-rpc.js';
import { broadcastSolTx, fetchSolLatestBlockhash, SOL_BASE_FEE_LAMPORTS } from './sol-send.js';

const SAMPLE_BLOCKHASH = '4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi';
const SAMPLE_SIGNATURE =
  '5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(handler: (url: string, init?: RequestInit) => Promise<Response> | Response) {
  const fn = vi.fn((input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return Promise.resolve(handler(url, init));
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('fetchSolLatestBlockhash', () => {
  it('fetches finalized blockhash and lastValidBlockHeight from Solana RPC', async () => {
    expect(SOL_BASE_FEE_LAMPORTS).toBe(5_000n);
    const fetchMock = stubFetch((url, init) => {
      expect(url).toBe(solanaPublicRpcUrl);
      const body = JSON.parse(String(init?.body ?? '{}'));
      expect(body.method).toBe('getLatestBlockhash');
      expect(body.params).toEqual([{ commitment: 'finalized' }]);
      return Response.json({
        jsonrpc: '2.0',
        id: 1,
        result: {
          context: { slot: 123 },
          value: {
            blockhash: SAMPLE_BLOCKHASH,
            lastValidBlockHeight: 300_000_000,
          },
        },
      });
    });

    await expect(fetchSolLatestBlockhash()).resolves.toEqual({
      blockhash: SAMPLE_BLOCKHASH,
      lastValidBlockHeight: 300_000_000,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects HTTP errors, RPC errors, missing result, and malformed blockhash payloads', async () => {
    stubFetch(() => new Response('', { status: 429, statusText: 'Too Many Requests' }));
    await expect(fetchSolLatestBlockhash()).rejects.toThrow(
      'SOL RPC getLatestBlockhash failed: 429 Too Many Requests'
    );

    stubFetch(() =>
      Response.json({
        jsonrpc: '2.0',
        id: 1,
        error: { code: -32005, message: 'Node is unhealthy' },
      })
    );
    await expect(fetchSolLatestBlockhash()).rejects.toThrow(
      'SOL RPC getLatestBlockhash error: Node is unhealthy'
    );

    stubFetch(() => Response.json({ jsonrpc: '2.0', id: 1 }));
    await expect(fetchSolLatestBlockhash()).rejects.toThrow(
      'SOL RPC getLatestBlockhash returned no result'
    );

    stubFetch(() =>
      Response.json({
        jsonrpc: '2.0',
        id: 1,
        result: { value: { blockhash: 'bad', lastValidBlockHeight: -1 } },
      })
    );
    await expect(fetchSolLatestBlockhash()).rejects.toThrow(/failed validation/);
  });
});

describe('broadcastSolTx', () => {
  it('submits base64 wire transaction via sendTransaction and returns signature txid', async () => {
    const sampleBase64 = 'AQIDBA==';
    const fetchMock = stubFetch((_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      expect(body.method).toBe('sendTransaction');
      expect(body.params).toEqual([
        sampleBase64,
        { encoding: 'base64', preflightCommitment: 'confirmed' },
      ]);
      return Response.json({ jsonrpc: '2.0', id: 1, result: SAMPLE_SIGNATURE });
    });

    await expect(broadcastSolTx(` ${sampleBase64} `)).resolves.toEqual({ txid: SAMPLE_SIGNATURE });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects malformed base64 before calling RPC', async () => {
    const fetchMock = stubFetch(() =>
      Response.json({ jsonrpc: '2.0', id: 1, result: SAMPLE_SIGNATURE })
    );
    await expect(broadcastSolTx('')).rejects.toThrow(/Invalid signed SOL transaction base64/);
    await expect(broadcastSolTx('abc')).rejects.toThrow(/Invalid signed SOL transaction base64/);
    await expect(broadcastSolTx('!!!=')).rejects.toThrow(/Invalid signed SOL transaction base64/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects RPC broadcast errors and malformed signature results', async () => {
    stubFetch(() =>
      Response.json({
        jsonrpc: '2.0',
        id: 1,
        error: { code: -32002, message: 'Transaction simulation failed' },
      })
    );
    await expect(broadcastSolTx('AQIDBA==')).rejects.toThrow(
      'SOL RPC sendTransaction error: Transaction simulation failed'
    );

    stubFetch(() => Response.json({ jsonrpc: '2.0', id: 1, result: 'short' }));
    await expect(broadcastSolTx('AQIDBA==')).rejects.toThrow(/failed validation/);
  });
});
