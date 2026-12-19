import { base64 } from '@scure/base';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  broadcastSuiTx,
  broadcastSuiTxOutcome,
  buildSuiTransferTxBytes,
  estimateSuiTransferFee,
  fetchSuiGasCoins,
  SUI_DEFAULT_GAS_BUDGET_MIST,
  SUI_GRAPHQL_URL,
  SUI_MIN_TRANSFER_FEE_MIST,
} from './sui-send.js';
import { decodeSuiTransactionData } from './sui-transaction-data.js';

const SUI_SENDER = '0x1111111111111111111111111111111111111111111111111111111111111111';
const SUI_RECIPIENT = '0x2222222222222222222222222222222222222222222222222222222222222222';
const COIN_1 = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const COIN_2 = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const COIN_3 = '0xcccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc';
const DIGEST = '9ZHNdhbqspzkYcHKxBT7QH1dBBjhugnJ5kT9UFys4QXM';
const SAMPLE_TX_BYTES = 'AQIDBA==';
const SAMPLE_SIG = 'BQYHCA==';
const SAMPLE_DIGEST = '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin';

afterEach(() => {
  vi.unstubAllGlobals();
});

interface GraphQlBody {
  query: string;
  variables: Record<string, unknown>;
}

function isGraphQlBody(value: unknown): value is GraphQlBody {
  return typeof value === 'object' && value !== null && 'query' in value && 'variables' in value;
}

function stubGraphQl(handler: (body: GraphQlBody) => Response) {
  const fn = vi.fn((input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    expect(url).toBe(SUI_GRAPHQL_URL);
    const body: unknown = JSON.parse(String(init?.body ?? '{}'));
    if (!isGraphQlBody(body)) throw new Error('expected a GraphQL body');
    return Promise.resolve(handler(body));
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

function coinNode(id: string, balance: string, version = 10) {
  return { address: id, version, digest: DIGEST, contents: { json: { id, balance } } };
}

function coinsPage(nodes: unknown[], hasNextPage = false, endCursor: string | null = null) {
  return Response.json({
    data: { address: { objects: { pageInfo: { hasNextPage, endCursor }, nodes } } },
  });
}

function gasPrice(price: string) {
  return Response.json({ data: { epoch: { referenceGasPrice: price } } });
}

describe('fetchSuiGasCoins', () => {
  it('reads SUI coin objects over GraphQL, following pages', async () => {
    const fetchMock = stubGraphQl((body) => {
      expect(body.query).toContain('0x2::coin::Coin<0x2::sui::SUI>');
      return body.variables.after === null
        ? coinsPage([coinNode(COIN_1, '500000000')], true, 'cursor-1')
        : coinsPage([coinNode(COIN_2, '2000000000', 11)]);
    });

    await expect(fetchSuiGasCoins(SUI_SENDER)).resolves.toEqual([
      { coinObjectId: COIN_1, version: '10', digest: DIGEST, balanceMist: 500_000_000n },
      { coinObjectId: COIN_2, version: '11', digest: DIGEST, balanceMist: 2_000_000_000n },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('rejects an invalid address, HTTP failures and GraphQL errors', async () => {
    stubGraphQl(() => coinsPage([]));
    await expect(fetchSuiGasCoins('0x1234')).rejects.toThrow(/Invalid address/);

    stubGraphQl(() => new Response('', { status: 503, statusText: 'Unavailable' }));
    await expect(fetchSuiGasCoins(SUI_SENDER)).rejects.toThrow(/503/);

    stubGraphQl(() => Response.json({ errors: [{ message: 'boom' }] }));
    await expect(fetchSuiGasCoins(SUI_SENDER)).rejects.toThrow(/boom/);
  });
});

describe('estimateSuiTransferFee', () => {
  it('enforces the minimum fee floor when the reference gas price is low', async () => {
    stubGraphQl(() => gasPrice('100'));
    await expect(estimateSuiTransferFee()).resolves.toEqual({
      referenceGasPriceMist: 100n,
      estimatedFeeMist: SUI_MIN_TRANSFER_FEE_MIST,
      gasBudgetMist: SUI_DEFAULT_GAS_BUDGET_MIST,
    });
  });

  it('scales the fee and budget when the reference gas price is high', async () => {
    stubGraphQl(() => gasPrice('5000'));
    await expect(estimateSuiTransferFee()).resolves.toEqual({
      referenceGasPriceMist: 5000n,
      estimatedFeeMist: 10_000_000n,
      gasBudgetMist: 20_000_000n,
    });
  });
});

describe('buildSuiTransferTxBytes', () => {
  it('builds the transfer locally from the largest coins and the reference gas price', async () => {
    stubGraphQl((body) =>
      body.query.includes('referenceGasPrice')
        ? gasPrice('750')
        : coinsPage([
            coinNode(COIN_1, '100000000'),
            coinNode(COIN_2, '3000000000'),
            coinNode(COIN_3, '2000000000'),
          ])
    );

    const built = await buildSuiTransferTxBytes({
      sender: SUI_SENDER,
      recipient: SUI_RECIPIENT,
      amountMist: 4_000_000_000n,
    });

    expect(built.gasBudgetMist).toBe(SUI_DEFAULT_GAS_BUDGET_MIST);
    const decoded = decodeSuiTransactionData(base64.decode(built.txBytesBase64));
    expect(decoded.sender).toBe(SUI_SENDER);
    expect(decoded.gasPriceMist).toBe(750n);
    expect(decoded.gasPayment.map((coin) => coin.objectId)).toEqual([COIN_2, COIN_3]);
  });

  it('rejects bad input and an insufficient balance', async () => {
    stubGraphQl((body) =>
      body.query.includes('referenceGasPrice')
        ? gasPrice('750')
        : coinsPage([coinNode(COIN_1, '5')])
    );
    await expect(
      buildSuiTransferTxBytes({ sender: SUI_SENDER, recipient: SUI_RECIPIENT, amountMist: 0n })
    ).rejects.toThrow(/amount must be positive/i);
    await expect(
      buildSuiTransferTxBytes({
        sender: SUI_SENDER,
        recipient: SUI_RECIPIENT,
        amountMist: 1n,
        gasBudgetMist: 0n,
      })
    ).rejects.toThrow(/gas budget must be positive/i);
    await expect(
      buildSuiTransferTxBytes({ sender: SUI_SENDER, recipient: SUI_RECIPIENT, amountMist: 1n })
    ).rejects.toThrow(/Insufficient SUI balance/i);
  });

  it('refuses a gas price that would not fit the gas budget', async () => {
    stubGraphQl((body) =>
      body.query.includes('referenceGasPrice')
        ? gasPrice('900000')
        : coinsPage([coinNode(COIN_1, '9000000000')])
    );
    await expect(
      buildSuiTransferTxBytes({ sender: SUI_SENDER, recipient: SUI_RECIPIENT, amountMist: 1n })
    ).rejects.toThrow(/gas price/i);
  });
});

describe('broadcastSuiTx', () => {
  it('executes over GraphQL and returns the transaction digest', async () => {
    stubGraphQl((body) => {
      expect(body.query).toContain('executeTransaction');
      expect(body.variables).toEqual({ tx: SAMPLE_TX_BYTES, sigs: [SAMPLE_SIG] });
      return Response.json({
        data: { executeTransaction: { effects: { digest: SAMPLE_DIGEST, status: 'SUCCESS' } } },
      });
    });
    await expect(
      broadcastSuiTx({ txBytesBase64: SAMPLE_TX_BYTES, signatureBase64: SAMPLE_SIG })
    ).resolves.toEqual({ txid: SAMPLE_DIGEST });
  });

  it('rejects invalid base64 before calling the node', async () => {
    await expect(
      broadcastSuiTx({ txBytesBase64: 'bad', signatureBase64: SAMPLE_SIG })
    ).rejects.toThrow(/Invalid SUI transaction bytes base64/);
    await expect(
      broadcastSuiTx({ txBytesBase64: SAMPLE_TX_BYTES, signatureBase64: 'bad' })
    ).rejects.toThrow(/Invalid SUI signature base64/);
  });

  it('reports a failed execution as a rejection with its digest', async () => {
    stubGraphQl(() =>
      Response.json({
        data: {
          executeTransaction: {
            effects: {
              digest: SAMPLE_DIGEST,
              status: 'FAILURE',
              executionError: { message: 'InsufficientGas' },
            },
          },
        },
      })
    );
    await expect(
      broadcastSuiTxOutcome({ txBytesBase64: SAMPLE_TX_BYTES, signatureBase64: SAMPLE_SIG })
    ).resolves.toEqual({
      status: 'rejected',
      reason: 'SUI transaction execution failed: InsufficientGas',
      txid: SAMPLE_DIGEST,
    });
  });

  it('separates a refused input from an uncertain node error', async () => {
    stubGraphQl(() =>
      Response.json({
        errors: [{ message: 'Invalid signature', extensions: { code: 'BAD_USER_INPUT' } }],
      })
    );
    await expect(
      broadcastSuiTxOutcome({ txBytesBase64: SAMPLE_TX_BYTES, signatureBase64: SAMPLE_SIG })
    ).resolves.toMatchObject({ status: 'rejected' });

    stubGraphQl(() => new Response('', { status: 504, statusText: 'Gateway Timeout' }));
    await expect(
      broadcastSuiTxOutcome({ txBytesBase64: SAMPLE_TX_BYTES, signatureBase64: SAMPLE_SIG })
    ).resolves.toMatchObject({
      status: 'uncertain',
      signed: { txBytesBase64: SAMPLE_TX_BYTES, signatureBase64: SAMPLE_SIG },
    });
  });
});
