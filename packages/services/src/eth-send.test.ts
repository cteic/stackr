import { afterEach, describe, expect, it, vi } from 'vitest';

import { ethPublicRpcUrl } from './eth-rpc.js';
import {
  broadcastEthTx,
  ETH_DEFAULT_PRIORITY_FEE_WEI,
  ETH_TRANSFER_GAS_LIMIT,
  fetchEthFeeData,
  fetchEthNonce,
} from './eth-send.js';

const ETH_ADDRESS = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94';
const TX_HASH = `0x${'a'.repeat(64)}`;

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

describe('fetchEthNonce', () => {
  it('queries eth_getTransactionCount pending and returns integer nonce', async () => {
    const fetchMock = stubFetch((url, init) => {
      expect(url).toBe(ethPublicRpcUrl);
      const parsed = JSON.parse(String(init?.body ?? '{}'));
      expect(parsed.method).toBe('eth_getTransactionCount');
      expect(parsed.params).toEqual([ETH_ADDRESS, 'pending']);
      return Response.json({ jsonrpc: '2.0', id: 1, result: '0x2a' });
    });

    await expect(fetchEthNonce(ETH_ADDRESS)).resolves.toBe(42);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid ETH addresses before calling RPC', async () => {
    const fetchMock = stubFetch(() => Response.json({ jsonrpc: '2.0', id: 1, result: '0x0' }));
    await expect(fetchEthNonce('not-an-eth-address')).rejects.toThrow(/Invalid address/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects HTTP errors, JSON-RPC errors, missing result, and unsafe nonces', async () => {
    stubFetch(() => new Response('', { status: 503, statusText: 'Service Unavailable' }));
    await expect(fetchEthNonce(ETH_ADDRESS)).rejects.toThrow(
      'ETH RPC eth_getTransactionCount failed: 503 Service Unavailable'
    );

    stubFetch(() =>
      Response.json({ jsonrpc: '2.0', id: 1, error: { code: -32000, message: 'rate limited' } })
    );
    await expect(fetchEthNonce(ETH_ADDRESS)).rejects.toThrow(
      'ETH RPC eth_getTransactionCount error: rate limited'
    );

    stubFetch(() => Response.json({ jsonrpc: '2.0', id: 1 }));
    await expect(fetchEthNonce(ETH_ADDRESS)).rejects.toThrow(
      'ETH RPC eth_getTransactionCount returned no result'
    );

    stubFetch(() => Response.json({ jsonrpc: '2.0', id: 1, result: '0x1fffffffffffff00' }));
    await expect(fetchEthNonce(ETH_ADDRESS)).rejects.toThrow(/safe integer/i);
  });
});

describe('fetchEthFeeData', () => {
  it('computes EIP-1559 fee data from latest block baseFeePerGas and maxPriorityFeePerGas', async () => {
    stubFetch((_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.method === 'eth_getBlockByNumber') {
        // 20 gwei
        return Response.json({
          jsonrpc: '2.0',
          id: 1,
          result: { baseFeePerGas: '0x4a817c800' },
        });
      }
      if (body.method === 'eth_maxPriorityFeePerGas') {
        // 2 gwei
        return Response.json({ jsonrpc: '2.0', id: 1, result: '0x77359400' });
      }
      throw new Error(`Unexpected method ${String(body.method)}`);
    });

    const data = await fetchEthFeeData();
    expect(data.baseFeePerGasWei).toBe(20_000_000_000n);
    expect(data.maxPriorityFeePerGasWei).toBe(2_000_000_000n);
    expect(data.maxFeePerGasWei).toBe(42_000_000_000n);
    expect(data.gasLimit).toBe(ETH_TRANSFER_GAS_LIMIT);
    expect(data.estimatedFeeWei).toBe(22_000_000_000n * 21_000n);
    expect(data.maxFeeWei).toBe(42_000_000_000n * 21_000n);
  });

  it('applies default priority tip when RPC returns zero priority fee', async () => {
    stubFetch((_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.method === 'eth_getBlockByNumber') {
        return Response.json({ jsonrpc: '2.0', id: 1, result: { baseFeePerGas: '0x3b9aca00' } });
      }
      if (body.method === 'eth_maxPriorityFeePerGas') {
        return Response.json({ jsonrpc: '2.0', id: 1, result: '0x0' });
      }
      throw new Error(`Unexpected method ${String(body.method)}`);
    });

    const data = await fetchEthFeeData(30_000n);
    expect(data.maxPriorityFeePerGasWei).toBe(ETH_DEFAULT_PRIORITY_FEE_WEI);
    expect(data.gasLimit).toBe(30_000n);
  });

  it('falls back to eth_gasPrice when eth_maxPriorityFeePerGas fails and when block lacks baseFeePerGas', async () => {
    // Case 1: maxPriorityFeePerGas errors and block lacks baseFeePerGas -> reuses gasPrice
    stubFetch((_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.method === 'eth_getBlockByNumber') {
        return Response.json({ jsonrpc: '2.0', id: 1, result: {} });
      }
      if (body.method === 'eth_maxPriorityFeePerGas') {
        return Response.json({
          jsonrpc: '2.0',
          id: 1,
          error: { code: -32601, message: 'Method not found' },
        });
      }
      if (body.method === 'eth_gasPrice') {
        // 1 gwei (< default priority tip)
        return Response.json({ jsonrpc: '2.0', id: 1, result: '0x3b9aca00' });
      }
      throw new Error(`Unexpected method ${String(body.method)}`);
    });

    const fallbackSmall = await fetchEthFeeData();
    expect(fallbackSmall.baseFeePerGasWei).toBe(1_000_000_000n);
    expect(fallbackSmall.maxPriorityFeePerGasWei).toBe(1_000_000_000n);

    // Case 2: maxPriorityFeePerGas succeeds, block lacks baseFeePerGas -> fetches eth_gasPrice for baseFee
    stubFetch((_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.method === 'eth_getBlockByNumber') {
        return Response.json({ jsonrpc: '2.0', id: 1, result: {} });
      }
      if (body.method === 'eth_maxPriorityFeePerGas') {
        return Response.json({ jsonrpc: '2.0', id: 1, result: '0x3b9aca00' });
      }
      if (body.method === 'eth_gasPrice') {
        return Response.json({ jsonrpc: '2.0', id: 1, result: '0x2540be400' });
      }
      throw new Error(`Unexpected method ${String(body.method)}`);
    });

    const fallbackBase = await fetchEthFeeData();
    expect(fallbackBase.baseFeePerGasWei).toBe(10_000_000_000n);
    expect(fallbackBase.maxPriorityFeePerGasWei).toBe(1_000_000_000n);

    // Case 3: maxPriorityFeePerGas fails and eth_gasPrice >= default tip -> caps fallback tip to default
    stubFetch((_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.method === 'eth_getBlockByNumber') {
        return Response.json({ jsonrpc: '2.0', id: 1, result: { baseFeePerGas: '0x2540be400' } });
      }
      if (body.method === 'eth_maxPriorityFeePerGas') {
        return new Response('', { status: 500, statusText: 'Error' });
      }
      if (body.method === 'eth_gasPrice') {
        return Response.json({ jsonrpc: '2.0', id: 1, result: '0x4a817c800' });
      }
      throw new Error(`Unexpected method ${String(body.method)}`);
    });

    const fallbackCapped = await fetchEthFeeData();
    expect(fallbackCapped.maxPriorityFeePerGasWei).toBe(ETH_DEFAULT_PRIORITY_FEE_WEI);
  });

  it('rejects non-positive gas limits before fetching', async () => {
    const fetchMock = stubFetch(() => Response.json({}));
    await expect(fetchEthFeeData(0n)).rejects.toThrow(/gas limit must be positive/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('broadcastEthTx', () => {
  it('calls eth_sendRawTransaction and returns lowercase validated tx hash', async () => {
    const fetchMock = stubFetch((_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      expect(body.method).toBe('eth_sendRawTransaction');
      expect(body.params).toEqual(['0x02deadbeef']);
      return Response.json({ jsonrpc: '2.0', id: 1, result: `0x${'A'.repeat(64)}` });
    });

    await expect(broadcastEthTx(' 0x02deadbeef ')).resolves.toEqual({ txid: TX_HASH });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects malformed raw tx hex before fetching', async () => {
    const fetchMock = stubFetch(() => Response.json({ jsonrpc: '2.0', id: 1, result: TX_HASH }));
    await expect(broadcastEthTx('deadbeef')).rejects.toThrow(/Invalid signed ETH transaction hex/);
    await expect(broadcastEthTx('0x123')).rejects.toThrow(/Invalid signed ETH transaction hex/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects RPC error and malformed tx hash response', async () => {
    stubFetch(() =>
      Response.json({
        jsonrpc: '2.0',
        id: 1,
        error: { code: -32000, message: 'insufficient funds for gas * price + value' },
      })
    );
    await expect(broadcastEthTx('0x02deadbeef')).rejects.toThrow(
      'ETH RPC eth_sendRawTransaction error: insufficient funds for gas * price + value'
    );

    stubFetch(() => Response.json({ jsonrpc: '2.0', id: 1, result: '0x1234' }));
    await expect(broadcastEthTx('0x02deadbeef')).rejects.toThrow(/failed validation/);
  });
});
