import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  broadcastSuiTx,
  buildSuiTransferTxBytes,
  estimateSuiTransferFee,
  fetchSuiGasCoins,
  SUI_DEFAULT_GAS_BUDGET_MIST,
  SUI_MIN_TRANSFER_FEE_MIST,
  SUI_PUBLIC_RPC_URL,
} from './sui-send.js';

const SUI_SENDER = '0x1111111111111111111111111111111111111111111111111111111111111111';
const SUI_RECIPIENT = '0x2222222222222222222222222222222222222222222222222222222222222222';
const COIN_1 = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const COIN_2 = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const COIN_3 = '0xcccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc';
const SAMPLE_TX_BYTES = 'AQIDBA==';
const SAMPLE_SIG = 'BQYHCA==';
const SAMPLE_DIGEST = '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin';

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

describe('fetchSuiGasCoins', () => {
  it('fetches and parses SUI coins with BigInt balances', async () => {
    const fetchMock = stubFetch((url, init) => {
      expect(url).toBe(SUI_PUBLIC_RPC_URL);
      const body = JSON.parse(String(init?.body ?? '{}'));
      expect(body.method).toBe('suix_getCoins');
      expect(body.params).toEqual([SUI_SENDER, '0x2::sui::SUI', null, 50]);
      return Response.json({
        jsonrpc: '2.0',
        id: 1,
        result: {
          data: [
            { coinObjectId: COIN_1, version: '10', digest: 'd1', balance: '500000000' },
            { coinObjectId: COIN_2, version: '11', digest: 'd2', balance: '2000000000' },
          ],
          hasNextPage: false,
        },
      });
    });

    const coins = await fetchSuiGasCoins(SUI_SENDER);
    expect(coins).toEqual([
      { coinObjectId: COIN_1, version: '10', digest: 'd1', balanceMist: 500_000_000n },
      { coinObjectId: COIN_2, version: '11', digest: 'd2', balanceMist: 2_000_000_000n },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid SUI address and RPC failures', async () => {
    const fetchMock = stubFetch(() => Response.json({}));
    await expect(fetchSuiGasCoins('0x1234')).rejects.toThrow(/Invalid address/);
    expect(fetchMock).not.toHaveBeenCalled();

    stubFetch(() => new Response('', { status: 502, statusText: 'Bad Gateway' }));
    await expect(fetchSuiGasCoins(SUI_SENDER)).rejects.toThrow(
      'SUI RPC suix_getCoins failed: 502 Bad Gateway'
    );

    stubFetch(() =>
      Response.json({ jsonrpc: '2.0', id: 1, error: { code: -32000, message: 'RPC overloaded' } })
    );
    await expect(fetchSuiGasCoins(SUI_SENDER)).rejects.toThrow(
      'SUI RPC suix_getCoins error: RPC overloaded'
    );

    stubFetch(() => Response.json({ jsonrpc: '2.0', id: 1 }));
    await expect(fetchSuiGasCoins(SUI_SENDER)).rejects.toThrow(
      'SUI RPC suix_getCoins returned no result'
    );
  });
});

describe('estimateSuiTransferFee', () => {
  it('enforces minimum transfer fee floor when reference gas price is low', async () => {
    stubFetch(() => Response.json({ jsonrpc: '2.0', id: 1, result: '750' }));
    const estimate = await estimateSuiTransferFee();
    expect(estimate).toEqual({
      referenceGasPriceMist: 750n,
      estimatedFeeMist: SUI_MIN_TRANSFER_FEE_MIST,
      gasBudgetMist: SUI_DEFAULT_GAS_BUDGET_MIST,
    });
  });

  it('scales estimated fee and gas budget when reference gas price is elevated', async () => {
    stubFetch(() => Response.json({ jsonrpc: '2.0', id: 1, result: '4000' }));
    const estimate = await estimateSuiTransferFee();
    expect(estimate).toEqual({
      referenceGasPriceMist: 4_000n,
      estimatedFeeMist: 8_000_000n,
      gasBudgetMist: 16_000_000n,
    });
  });
});

describe('buildSuiTransferTxBytes', () => {
  it('selects largest coins first and builds txBytes via unsafe_paySui', async () => {
    let paySuiParams: unknown = null;
    stubFetch((_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.method === 'suix_getCoins') {
        return Response.json({
          jsonrpc: '2.0',
          id: 1,
          result: {
            data: [
              { coinObjectId: COIN_1, version: '1', digest: 'd1', balance: '200000000' },
              { coinObjectId: COIN_2, version: '2', digest: 'd2', balance: '900000000' },
              { coinObjectId: COIN_3, version: '3', digest: 'd3', balance: '900000000' },
            ],
          },
        });
      }
      if (body.method === 'unsafe_paySui') {
        paySuiParams = body.params;
        return Response.json({ jsonrpc: '2.0', id: 1, result: { txBytes: SAMPLE_TX_BYTES } });
      }
      throw new Error(`Unexpected method ${String(body.method)}`);
    });

    const built = await buildSuiTransferTxBytes({
      sender: SUI_SENDER,
      recipient: SUI_RECIPIENT,
      amountMist: 1_000_000_000n,
    });

    expect(built).toEqual({
      txBytesBase64: SAMPLE_TX_BYTES,
      gasBudgetMist: SUI_DEFAULT_GAS_BUDGET_MIST,
    });
    expect(paySuiParams).toEqual([
      SUI_SENDER,
      [COIN_2, COIN_3],
      [SUI_RECIPIENT],
      ['1000000000'],
      SUI_DEFAULT_GAS_BUDGET_MIST.toString(),
    ]);
  });

  it('rejects invalid inputs, insufficient balance, and malformed RPC txBytes', async () => {
    await expect(
      buildSuiTransferTxBytes({
        sender: SUI_SENDER,
        recipient: SUI_RECIPIENT,
        amountMist: 0n,
      })
    ).rejects.toThrow(/amount must be positive/i);

    await expect(
      buildSuiTransferTxBytes({
        sender: SUI_SENDER,
        recipient: SUI_RECIPIENT,
        amountMist: 1_000n,
        gasBudgetMist: 0n,
      })
    ).rejects.toThrow(/gas budget must be positive/i);

    stubFetch((_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.method === 'suix_getCoins') {
        return Response.json({
          jsonrpc: '2.0',
          id: 1,
          result: {
            data: [{ coinObjectId: COIN_1, version: '1', digest: 'd1', balance: '5000000' }],
          },
        });
      }
      throw new Error(`Unexpected method ${String(body.method)}`);
    });

    await expect(
      buildSuiTransferTxBytes({
        sender: SUI_SENDER,
        recipient: SUI_RECIPIENT,
        amountMist: 1_000_000_000n,
      })
    ).rejects.toThrow(/Insufficient SUI balance/i);

    stubFetch((_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.method === 'suix_getCoins') {
        return Response.json({
          jsonrpc: '2.0',
          id: 1,
          result: {
            data: [{ coinObjectId: COIN_1, version: '1', digest: 'd1', balance: '5000000000' }],
          },
        });
      }
      return Response.json({ jsonrpc: '2.0', id: 1, result: { txBytes: 'abc' } });
    });

    await expect(
      buildSuiTransferTxBytes({
        sender: SUI_SENDER,
        recipient: SUI_RECIPIENT,
        amountMist: 1_000_000n,
      })
    ).rejects.toThrow(/invalid base64/i);
  });
});

describe('broadcastSuiTx', () => {
  it('calls sui_executeTransactionBlock and returns transaction digest', async () => {
    const fetchMock = stubFetch((_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      expect(body.method).toBe('sui_executeTransactionBlock');
      expect(body.params).toEqual([
        SAMPLE_TX_BYTES,
        [SAMPLE_SIG],
        { showEffects: true },
        'WaitForLocalExecution',
      ]);
      return Response.json({
        jsonrpc: '2.0',
        id: 1,
        result: {
          digest: SAMPLE_DIGEST,
          effects: { status: { status: 'success' } },
        },
      });
    });

    await expect(
      broadcastSuiTx({ txBytesBase64: SAMPLE_TX_BYTES, signatureBase64: SAMPLE_SIG })
    ).resolves.toEqual({ txid: SAMPLE_DIGEST });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid base64 inputs before calling RPC', async () => {
    const fetchMock = stubFetch(() => Response.json({}));
    await expect(
      broadcastSuiTx({ txBytesBase64: 'bad', signatureBase64: SAMPLE_SIG })
    ).rejects.toThrow(/Invalid SUI transaction bytes base64/);
    await expect(
      broadcastSuiTx({ txBytesBase64: SAMPLE_TX_BYTES, signatureBase64: 'bad' })
    ).rejects.toThrow(/Invalid SUI signature base64/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('throws when on-chain execution effects report failure', async () => {
    stubFetch(() =>
      Response.json({
        jsonrpc: '2.0',
        id: 1,
        result: {
          digest: SAMPLE_DIGEST,
          effects: { status: { status: 'failure', error: 'InsufficientGas' } },
        },
      })
    );
    await expect(
      broadcastSuiTx({ txBytesBase64: SAMPLE_TX_BYTES, signatureBase64: SAMPLE_SIG })
    ).rejects.toThrow('SUI transaction execution failed: InsufficientGas');

    stubFetch(() =>
      Response.json({
        jsonrpc: '2.0',
        id: 1,
        result: {
          digest: SAMPLE_DIGEST,
          effects: { status: { status: 'failure' } },
        },
      })
    );
    await expect(
      broadcastSuiTx({ txBytesBase64: SAMPLE_TX_BYTES, signatureBase64: SAMPLE_SIG })
    ).rejects.toThrow('SUI transaction execution failed: failure');
  });
});
