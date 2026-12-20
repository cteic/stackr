import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  estimateEthTransferGas,
  EthFeeAboveQuoteError,
  prepareEthSendFromQuote,
  quoteEthSend,
  type EthSendQuote,
} from './eth-send.js';

const FROM = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94';
const TO = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
const GWEI = 1_000_000_000n;

afterEach(() => {
  vi.unstubAllGlobals();
});

interface RpcState {
  chainId: string;
  code: string;
  estimateGas: string;
  baseFee: bigint;
  tip: bigint;
}

function stubRpc(state: RpcState) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      const body: unknown = JSON.parse(String(init?.body ?? '{}'));
      const method =
        typeof body === 'object' && body !== null && 'method' in body ? String(body.method) : '';
      calls.push(method);
      const results: Record<string, unknown> = {
        eth_chainId: state.chainId,
        eth_getCode: state.code,
        eth_estimateGas: state.estimateGas,
        eth_getBlockByNumber: { baseFeePerGas: `0x${state.baseFee.toString(16)}` },
        eth_maxPriorityFeePerGas: `0x${state.tip.toString(16)}`,
      };
      return Response.json({ jsonrpc: '2.0', id: 1, result: results[method] });
    })
  );
  return calls;
}

const MAINNET: RpcState = {
  chainId: '0x1',
  code: '0x',
  estimateGas: '0x5208',
  baseFee: 10n * GWEI,
  tip: 2n * GWEI,
};

describe('ETH send quote', () => {
  it('keeps 21,000 gas for a recipient with no code, without asking for an estimate', async () => {
    const calls = stubRpc(MAINNET);
    await expect(estimateEthTransferGas({ from: FROM, to: TO, amountWei: 1n })).resolves.toBe(
      21_000n
    );
    expect(calls).not.toContain('eth_estimateGas');
  });

  it('estimates gas plus a 20% margin for a contract recipient', async () => {
    stubRpc({ ...MAINNET, code: '0x6080', estimateGas: `0x${(50_000).toString(16)}` });
    await expect(estimateEthTransferGas({ from: FROM, to: TO, amountWei: 1n })).resolves.toBe(
      60_000n
    );
  });

  it('refuses a recipient that wants more gas than a transfer should', async () => {
    stubRpc({ ...MAINNET, code: '0x6080', estimateGas: `0x${(900_000).toString(16)}` });
    await expect(estimateEthTransferGas({ from: FROM, to: TO, amountWei: 1n })).rejects.toThrow(
      /more gas/
    );
  });

  it('quotes gas limit, max fee and total debit', async () => {
    stubRpc(MAINNET);
    const quote = await quoteEthSend({ from: FROM, to: TO, amountWei: 10n ** 18n });
    expect(quote).toMatchObject({
      chainId: 1,
      gasLimit: 21_000n,
      maxFeePerGasWei: 22n * GWEI,
      maxFeeWei: 21_000n * 22n * GWEI,
      totalMaxDebitWei: 10n ** 18n + 21_000n * 22n * GWEI,
    });
  });

  it('refuses to quote when the RPC serves another chain', async () => {
    stubRpc({ ...MAINNET, chainId: '0xaa36a7' });
    await expect(quoteEthSend({ from: FROM, to: TO, amountWei: 1n })).rejects.toThrow(
      /chain 11155111, expected chain 1/
    );
  });

  describe('prepareEthSendFromQuote', () => {
    async function quoteAt(state: RpcState): Promise<EthSendQuote> {
      stubRpc(state);
      return quoteEthSend({ from: FROM, to: TO, amountWei: 1n });
    }

    it('signs with the quoted fee when the network fee is within tolerance', async () => {
      const quote = await quoteAt(MAINNET);
      stubRpc({ ...MAINNET, baseFee: 11n * GWEI });
      await expect(prepareEthSendFromQuote(quote)).resolves.toEqual({
        chainId: 1,
        gasLimit: 21_000n,
        maxFeePerGasWei: 22n * GWEI,
        maxPriorityFeePerGasWei: 2n * GWEI,
      });
    });

    it('refuses to sign when the fee rose more than 20% past the quote', async () => {
      const quote = await quoteAt(MAINNET);
      stubRpc({ ...MAINNET, baseFee: 14n * GWEI });
      await expect(prepareEthSendFromQuote(quote)).rejects.toBeInstanceOf(EthFeeAboveQuoteError);
    });

    it('refuses to sign when the chain changed after the quote', async () => {
      const quote = await quoteAt(MAINNET);
      stubRpc({ ...MAINNET, chainId: '0x89' });
      await expect(prepareEthSendFromQuote(quote)).rejects.toThrow(/chain 137/);
    });
  });
});
