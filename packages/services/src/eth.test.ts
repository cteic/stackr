import { afterEach, describe, expect, it, vi } from 'vitest';

import { fetchEthBalance } from './eth.js';

const ADDRESS = '0xDe00000000000000000000000000000000000001';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('fetchEthBalance', () => {
  it('returns the Etherscan balance when the envelope succeeds', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ status: '1', message: 'OK', result: '2500000000000000000' }),
          { status: 200 }
        )
      );

    const balance = await fetchEthBalance(ADDRESS);

    expect(balance.chain).toBe('eth');
    expect(balance.balance).toBe('2.500000000000000000');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('falls back to eth_getBalance JSON-RPC when keyless Etherscan V2 rejects the request', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ status: '0', message: 'NOTOK', result: 'Missing/Invalid API Key' }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: '0x15af1d78b58c40000' }), {
          status: 200,
        })
      );

    const balance = await fetchEthBalance(ADDRESS);

    expect(balance.balance).toBe('25.000000000000000000');
    expect(balance.rawBalance).toBe('25000000000000000000');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('throws when both Etherscan and JSON-RPC fail', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: '0', message: 'NOTOK', result: '' }), { status: 200 })
      )
      .mockResolvedValueOnce(new Response('upstream error', { status: 502 }));

    await expect(fetchEthBalance(ADDRESS)).rejects.toThrow('Etherscan API error: NOTOK');
  });
});
