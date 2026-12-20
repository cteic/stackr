import { afterEach, describe, expect, it, vi } from 'vitest';

import { isRateLimited } from './service-error.js';
import { SOL_NETWORK_BUSY_MESSAGE, solanaPublicRpcUrl } from './sol-rpc.js';
import {
  broadcastSolTx,
  broadcastSolTxOutcome,
  cachedSolRentExemptMinimum,
  fetchSolLatestBlockhash,
  fetchSolRentExemptMinimum,
  resetSolRentExemptMinimumCache,
  SOL_BASE_FEE_LAMPORTS,
  SOL_RENT_EXEMPT_FALLBACK_LAMPORTS,
} from './sol-send.js';
import { fetchSolBalance } from './sol.js';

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
    stubFetch(() => new Response('', { status: 503, statusText: 'Service Unavailable' }));
    await expect(fetchSolLatestBlockhash()).rejects.toThrow(
      'SOL RPC getLatestBlockhash failed: 503 Service Unavailable'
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

describe('fetchSolRentExemptMinimum', () => {
  afterEach(() => {
    resetSolRentExemptMinimumCache();
  });

  function stubRent(reply: () => Response) {
    return stubFetch((_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      expect(body.method).toBe('getMinimumBalanceForRentExemption');
      expect(body.params).toEqual([0]);
      return reply();
    });
  }

  it('reads the minimum from the network once and caches it for the session', async () => {
    const fetchMock = stubRent(() => Response.json({ jsonrpc: '2.0', id: 1, result: 900_000 }));
    expect(cachedSolRentExemptMinimum()).toBe(SOL_RENT_EXEMPT_FALLBACK_LAMPORTS);
    await expect(fetchSolRentExemptMinimum()).resolves.toBe(900_000n);
    await expect(fetchSolRentExemptMinimum()).resolves.toBe(900_000n);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cachedSolRentExemptMinimum()).toBe(900_000n);
  });

  it('falls back to the constant on failure, a bad value or an absurd value, and does not cache it', async () => {
    const replies = [
      () => new Response('down', { status: 503 }),
      () => new Response('busy', { status: 429 }),
      () => Response.json({ jsonrpc: '2.0', id: 1, result: -1 }),
      () => Response.json({ jsonrpc: '2.0', id: 1, result: 0 }),
      () => Response.json({ jsonrpc: '2.0', id: 1, result: 445_439 }),
      () => Response.json({ jsonrpc: '2.0', id: 1, result: 8_908_801 }),
      () => Response.json({ jsonrpc: '2.0', id: 1, result: 2_000_000_000 }),
      () => Response.json({ jsonrpc: '2.0', id: 1, result: 'lots' }),
      () => Response.json({ jsonrpc: '2.0', id: 1, error: { code: -32601, message: 'nope' } }),
    ];
    for (const reply of replies) {
      const fetchMock = stubRent(reply);
      await expect(fetchSolRentExemptMinimum()).resolves.toBe(890_880n);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
    expect(cachedSolRentExemptMinimum()).toBe(890_880n);
  });
});

describe('fetchSolRentExemptMinimum range', () => {
  afterEach(() => {
    resetSolRentExemptMinimumCache();
  });

  it('accepts half and ten times the fallback, and asks again after a refused value', async () => {
    for (const lamports of [445_440, 8_908_800]) {
      resetSolRentExemptMinimumCache();
      stubFetch(() => Response.json({ jsonrpc: '2.0', id: 1, result: lamports }));
      await expect(fetchSolRentExemptMinimum()).resolves.toBe(BigInt(lamports));
    }
    resetSolRentExemptMinimumCache();
    const refused = stubFetch(() => Response.json({ jsonrpc: '2.0', id: 1, result: 1 }));
    await expect(fetchSolRentExemptMinimum()).resolves.toBe(890_880n);
    await expect(fetchSolRentExemptMinimum()).resolves.toBe(890_880n);
    expect(refused).toHaveBeenCalledTimes(2);
  });
});

describe('Solana RPC rate limits', () => {
  it('turns a 429 on a read into a rate-limited "try again" error', async () => {
    stubFetch(() => new Response('Too many requests', { status: 429 }));
    const error = await fetchSolLatestBlockhash().catch((err: unknown) => err);
    expect(isRateLimited(error)).toBe(true);
    expect(error).toMatchObject({ message: SOL_NETWORK_BUSY_MESSAGE });
  });

  it('turns a 429 on a balance read into the same error', async () => {
    stubFetch(() => new Response('Too many requests', { status: 429 }));
    const error = await fetchSolBalance('11111111111111111111111111111111').catch(
      (err: unknown) => err
    );
    expect(isRateLimited(error)).toBe(true);
  });

  it('keeps a 429 on broadcast uncertain with the same message, so the same bytes can be sent again', async () => {
    stubFetch(() => new Response('Too many requests', { status: 429 }));
    const signed = 'AQID'.repeat(30);
    await expect(broadcastSolTxOutcome(signed)).resolves.toEqual({
      status: 'uncertain',
      reason: SOL_NETWORK_BUSY_MESSAGE,
      signed,
    });
  });
});
