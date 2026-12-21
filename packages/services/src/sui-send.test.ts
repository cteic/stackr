import { base64 } from '@scure/base';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  broadcastSuiTx,
  broadcastSuiTxOutcome,
  buildSuiTransferTxBytes,
  estimateSuiTransferFee,
  fetchSuiGasCoins,
  quoteSuiTransferFee,
  SUI_DEFAULT_GAS_BUDGET_MIST,
  SUI_GRAPHQL_URL,
  SUI_MIN_TRANSFER_FEE_MIST,
  SUI_TRANSFER_STORAGE_COST_MIST,
  suiFeeFromGasSummary,
  suiTransferBudgetFloor,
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

describe('suiFeeFromGasSummary', () => {
  it('budgets computation plus storage with a 50% margin, rounded up', () => {
    expect(
      suiFeeFromGasSummary(
        { computationCostMist: 100_000n, storageCostMist: 1_976_000n, storageRebateMist: 987_901n },
        100n
      )
    ).toEqual({
      referenceGasPriceMist: 100n,
      // Net charge: 100,000 + 1,976,000 - 987,901.
      estimatedFeeMist: 1_088_099n,
      gasBudgetMist: 3_114_000n,
    });
    // 3,000,001 x 1.5 = 4,500,001.5, rounded up.
    expect(
      suiFeeFromGasSummary(
        { computationCostMist: 3_000_001n, storageCostMist: 0n, storageRebateMist: 0n },
        0n,
        5_000n
      ).gasBudgetMist
    ).toBe(4_500_002n);
  });

  it('never budgets under what a plain transfer costs, even if the dry run under-reports', () => {
    // (750 x 1,000 computation + 1,976,000 storage) x 1.5 = 4,089,000, under 0.01 SUI.
    expect(suiTransferBudgetFloor(750n)).toBe(4_089_000n);
    expect(suiTransferBudgetFloor(750n)).toBeLessThan(SUI_DEFAULT_GAS_BUDGET_MIST);
    expect(
      suiFeeFromGasSummary(
        { computationCostMist: 75_000n, storageCostMist: 0n, storageRebateMist: 0n },
        750n
      )
    ).toEqual({
      referenceGasPriceMist: 750n,
      estimatedFeeMist: 75_000n,
      gasBudgetMist: 4_089_000n,
    });
    expect(SUI_TRANSFER_STORAGE_COST_MIST).toBe(1_976_000n);
  });

  it('keeps the reference gas price times the transfer gas units when that is higher', () => {
    // At 100,000 MIST: (100,000,000 + 1,976,000) x 1.5 = 152,964,000 < 200,000,000.
    expect(suiTransferBudgetFloor(100_000n)).toBe(200_000_000n);
  });

  it('reports at least the computation cost when the rebate exceeds storage', () => {
    expect(
      suiFeeFromGasSummary(
        { computationCostMist: 100_000n, storageCostMist: 1_000n, storageRebateMist: 900_000n },
        100n
      ).estimatedFeeMist
    ).toBe(100_000n);
  });
});

describe('quoteSuiTransferFee', () => {
  const GAS_SUMMARY = { computationCost: 100000, storageCost: 1976000, storageRebate: 987901 };

  function stubSuiNetwork(
    coins: unknown[],
    simulate: (tx: string) => Response = () =>
      Response.json({
        data: {
          simulateTransaction: {
            effects: { status: 'SUCCESS', gasEffects: { gasSummary: GAS_SUMMARY } },
          },
        },
      })
  ) {
    const simulated: string[] = [];
    const fn = stubGraphQl((body) => {
      if (body.query.includes('referenceGasPrice')) return gasPrice('100');
      if (body.query.includes('simulateTransaction')) {
        const tx = body.variables.tx;
        const value =
          typeof tx === 'object' && tx !== null && 'bcs' in tx && typeof tx.bcs === 'object'
            ? tx.bcs
            : null;
        const bytes =
          value !== null && 'value' in value && typeof value.value === 'string' ? value.value : '';
        simulated.push(bytes);
        return simulate(bytes);
      }
      return coinsPage(coins);
    });
    return { fn, simulated };
  }

  it('sizes the budget from a dry run of the real transfer', async () => {
    const { simulated } = stubSuiNetwork([
      coinNode(COIN_1, '3000000000'),
      coinNode(COIN_2, '2000000000'),
    ]);
    await expect(
      quoteSuiTransferFee({
        sender: SUI_SENDER,
        recipient: SUI_RECIPIENT,
        amountMist: 1_000_000_000n,
      })
    ).resolves.toEqual({
      fee: { referenceGasPriceMist: 100n, estimatedFeeMist: 1_088_099n, gasBudgetMist: 3_114_000n },
      totalMist: 5_000_000_000n,
      feeSource: 'dry-run',
    });
    const [bytes = ''] = simulated;
    const decoded = decodeSuiTransactionData(base64.decode(bytes));
    expect(decoded.sender).toBe(SUI_SENDER);
    expect(decoded.gasBudgetMist).toBe(SUI_DEFAULT_GAS_BUDGET_MIST);
    expect(decoded.gasPriceMist).toBe(100n);
  });

  it('dry-runs a max send with every coin, and the near-max transfer then builds', async () => {
    const { simulated } = stubSuiNetwork([
      coinNode(COIN_1, '3000000000'),
      coinNode(COIN_2, '2000000000'),
      coinNode(COIN_3, '5000000'),
    ]);
    const quote = await quoteSuiTransferFee({
      sender: SUI_SENDER,
      recipient: SUI_RECIPIENT,
      amountMist: 'max',
    });
    const [bytes = ''] = simulated;
    expect(decodeSuiTransactionData(base64.decode(bytes)).gasPayment).toHaveLength(3);
    expect(quote.fee.gasBudgetMist).toBe(3_114_000n);

    // The old 0.01 SUI floor would refuse this amount; the dry-run budget fits.
    const amountMist = quote.totalMist - quote.fee.gasBudgetMist;
    expect(amountMist).toBe(5_001_886_000n);
    await expect(
      buildSuiTransferTxBytes({
        sender: SUI_SENDER,
        recipient: SUI_RECIPIENT,
        amountMist,
        gasBudgetMist: SUI_DEFAULT_GAS_BUDGET_MIST,
        gasPriceMist: 100n,
      })
    ).rejects.toThrow(/Insufficient SUI balance/);
    const built = await buildSuiTransferTxBytes({
      sender: SUI_SENDER,
      recipient: SUI_RECIPIENT,
      amountMist,
      gasBudgetMist: quote.fee.gasBudgetMist,
      gasPriceMist: quote.fee.referenceGasPriceMist,
    });
    const decoded = decodeSuiTransactionData(base64.decode(built.txBytesBase64));
    expect(decoded.gasBudgetMist).toBe(3_114_000n);
    expect(decoded.gasPayment).toHaveLength(3);
  });

  it('falls back to the fixed estimate when the dry run fails, and says why', async () => {
    const failures: [() => Response, string][] = [
      [() => new Response('down', { status: 500 }), 'unavailable'],
      [() => Response.json({ errors: [{ message: 'simulation failed' }] }), 'unavailable'],
      [
        () =>
          Response.json({
            data: {
              simulateTransaction: {
                effects: { status: 'FAILURE', gasEffects: { gasSummary: GAS_SUMMARY } },
              },
            },
          }),
        'dry-run-failed',
      ],
      [
        () =>
          Response.json({
            data: {
              simulateTransaction: {
                effects: { status: 'SUCCESS', gasEffects: { gasSummary: { computationCost: -1 } } },
              },
            },
          }),
        'schema-mismatch',
      ],
    ];
    for (const [failure, reason] of failures) {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      stubSuiNetwork([coinNode(COIN_1, '3000000000')], failure);
      await expect(
        quoteSuiTransferFee({ sender: SUI_SENDER, recipient: SUI_RECIPIENT, amountMist: 1n })
      ).resolves.toMatchObject({
        fee: {
          referenceGasPriceMist: 100n,
          estimatedFeeMist: SUI_MIN_TRANSFER_FEE_MIST,
          gasBudgetMist: SUI_DEFAULT_GAS_BUDGET_MIST,
        },
        totalMist: 3_000_000_000n,
        feeSource: 'fallback',
        fallbackReason: reason,
      });
      // Only a changed reply shape is logged; an outage is expected now and then.
      expect(warn).toHaveBeenCalledTimes(reason === 'schema-mismatch' ? 1 : 0);
      warn.mockRestore();
    }
  });

  it('skips the dry run when the coins cannot cover a budget', async () => {
    const { simulated } = stubSuiNetwork([coinNode(COIN_1, '300000')]);
    const quote = await quoteSuiTransferFee({
      sender: SUI_SENDER,
      recipient: SUI_RECIPIENT,
      amountMist: 'max',
    });
    expect(simulated).toHaveLength(0);
    expect(quote).toMatchObject({ feeSource: 'fallback', fallbackReason: 'not-run' });
    expect(quote.totalMist).toBe(300_000n);
  });
});
