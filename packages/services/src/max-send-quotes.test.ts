import { afterEach, describe, expect, it, vi } from 'vitest';

import { planBtcSendFromQuote, quoteBtcMaxSend } from './btc-send-quote.js';
import type { BtcUtxo } from './btc-send.js';
import { formatOutpoint, type BtcCoinAsset, type UtxoIndexResult } from './btc-utxo-protection.js';
import {
  ETH_MAX_GAS_UNSETTLED_MESSAGE,
  ETH_MAX_PENDING_MESSAGE,
  fetchEthBalanceWei,
  hasPendingEthTransaction,
  quoteEthMaxSend,
} from './eth-send.js';
import {
  fetchStxHasPendingOutgoing,
  fetchStxSpendableMicroStx,
  quoteStxMaxSend,
  STX_MAX_PENDING_MESSAGE,
} from './stx-send.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

function urlOf(input: string | URL | Request): string {
  return typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
}

describe('quoteBtcMaxSend', () => {
  const TX = (n: number) => n.toString(16).padStart(64, '0');
  const RECIPIENT_P2WPKH = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
  const RECIPIENT_P2TR = 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr';

  function utxo(n: number, valueSats: bigint, confirmed = true): BtcUtxo {
    return { txid: TX(n), vout: 0, valueSats, confirmed };
  }

  const UNCONFIGURED: UtxoIndexResult = { status: 'unconfigured', reason: 'no indexer' };

  it('spends every verified clean coin, leaves out protected ones, and the plan signs it', () => {
    const clean = [utxo(1, 60_000n), utxo(2, 40_000n), utxo(3, 2_000n)];
    const inscribed = utxo(4, 9_000n);
    const all = [...clean, inscribed];
    const byOutpoint = new Map<string, BtcCoinAsset[]>(
      clean.map((u) => [formatOutpoint(u.txid, u.vout), []])
    );
    byOutpoint.set(formatOutpoint(inscribed.txid, inscribed.vout), [
      { id: 'inscription:abc', kind: 'inscription', label: 'Inscription #1' },
    ]);
    const indexResult: UtxoIndexResult = {
      status: 'verified',
      provider: 'ord',
      coversUnconfirmed: false,
      byOutpoint,
    };
    const quote = quoteBtcMaxSend({
      utxos: all,
      indexResult,
      recipient: RECIPIENT_P2WPKH,
      feeRateSatPerVbyte: 4,
    });
    // 3 inputs, 1 output: 226 vB at 4 sat/vB.
    expect(quote).toMatchObject({
      amountSats: 101_096n,
      feeSats: 904n,
      changeSats: 0n,
      inputCount: 3,
      totalDebitSats: 102_000n,
      protectionMode: 'verified',
    });
    expect(quote.inputs.map((u) => u.txid)).not.toContain(inscribed.txid);

    const plan = planBtcSendFromQuote({ quote, utxos: all, indexResult });
    expect(plan).toMatchObject({ amountSats: 101_096n, changeSats: 0n, feeSats: 904n });
  });

  it('uses the size rule without an indexer: small and unconfirmed coins are held back', () => {
    const quote = quoteBtcMaxSend({
      utxos: [utxo(1, 50_000n), utxo(2, 10_000n), utxo(3, 80_000n, false)],
      indexResult: UNCONFIGURED,
      recipient: RECIPIENT_P2TR,
      feeRateSatPerVbyte: 2,
    });
    expect(quote).toMatchObject({
      amountSats: 49_778n,
      feeSats: 222n,
      inputCount: 1,
      protectionIsHeuristic: true,
    });
  });

  it('refuses when nothing is spendable, when only dust is left, and when the indexer failed', () => {
    expect(() =>
      quoteBtcMaxSend({
        utxos: [utxo(1, 9_000n)],
        indexResult: UNCONFIGURED,
        recipient: RECIPIENT_P2WPKH,
        feeRateSatPerVbyte: 2,
      })
    ).toThrow(/every coin is protected or held back/);
    expect(() =>
      quoteBtcMaxSend({
        utxos: [utxo(1, 10_001n)],
        indexResult: UNCONFIGURED,
        recipient: RECIPIENT_P2WPKH,
        feeRateSatPerVbyte: 90,
      })
    ).toThrow(/only 11 sats are left/);
    expect(() =>
      quoteBtcMaxSend({
        utxos: [utxo(1, 50_000n)],
        indexResult: { status: 'failed', reason: 'indexer HTTP 500' },
        recipient: RECIPIENT_P2WPKH,
        feeRateSatPerVbyte: 2,
      })
    ).toThrow(/indexer HTTP 500/);
  });

  it('keeps the fee guard: a fee over half the amount is refused', () => {
    expect(() =>
      quoteBtcMaxSend({
        utxos: [utxo(1, 12_000n)],
        indexResult: UNCONFIGURED,
        recipient: RECIPIENT_P2WPKH,
        feeRateSatPerVbyte: 60,
      })
    ).toThrow(/more than 50% of the amount/);
  });
});

describe('STX max send', () => {
  const STX_ADDRESS = 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7';
  const SETTLED = { last_mempool_tx_nonce: null, last_executed_tx_nonce: 4 };

  function stubHiro(
    balance: { balance: string; locked: string },
    feePerByte = '1',
    nonces: {
      last_mempool_tx_nonce: number | null;
      last_executed_tx_nonce: number | null;
    } = SETTLED
  ) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = urlOf(input);
        if (url.endsWith('/v2/fees/transfer')) return new Response(feePerByte);
        if (url.endsWith('/stx')) return Response.json({ ...balance, total_sent: '0' });
        if (url.endsWith('/nonces')) return Response.json({ ...nonces, possible_next_nonce: 5 });
        throw new Error(`unexpected URL ${url}`);
      })
    );
  }

  it('reads the unlocked balance, never below zero', async () => {
    stubHiro({ balance: '5000000', locked: '1000000' });
    await expect(fetchStxSpendableMicroStx(STX_ADDRESS)).resolves.toBe(4_000_000n);
    stubHiro({ balance: '1000000', locked: '2000000' });
    await expect(fetchStxSpendableMicroStx(STX_ADDRESS)).resolves.toBe(0n);
  });

  it('refuses a balance that is not an integer string', async () => {
    stubHiro({ balance: '1.5', locked: '0' });
    await expect(fetchStxSpendableMicroStx(STX_ADDRESS)).rejects.toThrow(/failed validation/);
  });

  it('quotes the balance minus the fee, so the total debit is the balance', async () => {
    stubHiro({ balance: '2500000', locked: '0' }, '2');
    await expect(quoteStxMaxSend({ address: STX_ADDRESS })).resolves.toEqual({
      amountMicroStx: 2_499_640n,
      feeMicroStx: 360n,
      totalDebitMicroStx: 2_500_000n,
    });
  });

  it('refuses a balance that only covers the fee, and a fee over half the amount', async () => {
    stubHiro({ balance: '180', locked: '0' });
    await expect(quoteStxMaxSend({ address: STX_ADDRESS })).rejects.toThrow(/Not enough STX/);
    stubHiro({ balance: '300', locked: '0' });
    await expect(quoteStxMaxSend({ address: STX_ADDRESS })).rejects.toThrow(/more than half/);
  });

  it('refuses Max while the sender has a send in the mempool', async () => {
    stubHiro({ balance: '2500000', locked: '0' }, '1', {
      last_mempool_tx_nonce: 5,
      last_executed_tx_nonce: 4,
    });
    await expect(fetchStxHasPendingOutgoing(STX_ADDRESS)).resolves.toBe(true);
    await expect(quoteStxMaxSend({ address: STX_ADDRESS })).rejects.toThrow(
      STX_MAX_PENDING_MESSAGE
    );
    stubHiro({ balance: '2500000', locked: '0' }, '1', {
      last_mempool_tx_nonce: 0,
      last_executed_tx_nonce: null,
    });
    await expect(fetchStxHasPendingOutgoing(STX_ADDRESS)).resolves.toBe(true);
    stubHiro({ balance: '2500000', locked: '0' }, '1', {
      last_mempool_tx_nonce: 4,
      last_executed_tx_nonce: 4,
    });
    await expect(fetchStxHasPendingOutgoing(STX_ADDRESS)).resolves.toBe(false);
  });
});

describe('ETH max send', () => {
  const FROM = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94';
  const TO = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
  const GWEI = 1_000_000_000n;

  /** What the recipient's code needs for a value: gas units, or a revert reason. */
  type GasForValue = (valueWei: bigint) => bigint | { revert: string };

  function estimateValue(params: unknown): bigint {
    const [call] = Array.isArray(params) ? params : [];
    const value =
      typeof call === 'object' && call !== null && 'value' in call ? String(call.value) : '0x0';
    return BigInt(value);
  }

  function stubRpc(
    balanceWei: bigint,
    code = '0x',
    nonces = { pending: 3, latest: 3 },
    gasFor: GasForValue = () => 50_000n
  ) {
    const estimates: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
        const body: unknown = JSON.parse(String(init?.body ?? '{}'));
        const method =
          typeof body === 'object' && body !== null && 'method' in body ? String(body.method) : '';
        if (method === 'eth_estimateGas' && typeof body === 'object' && body !== null) {
          const params = 'params' in body ? body.params : null;
          estimates.push(params);
          const gas = gasFor(estimateValue(params));
          return typeof gas === 'bigint'
            ? Response.json({ jsonrpc: '2.0', id: 1, result: `0x${gas.toString(16)}` })
            : Response.json({ jsonrpc: '2.0', id: 1, error: { code: 3, message: gas.revert } });
        }
        if (method === 'eth_getTransactionCount' && typeof body === 'object' && body !== null) {
          const tag = 'params' in body && Array.isArray(body.params) ? body.params[1] : '';
          const nonce = tag === 'pending' ? nonces.pending : nonces.latest;
          return Response.json({ jsonrpc: '2.0', id: 1, result: `0x${nonce.toString(16)}` });
        }
        const results: Record<string, unknown> = {
          eth_chainId: '0x1',
          eth_getBalance: `0x${balanceWei.toString(16)}`,
          eth_getCode: code,
          eth_getBlockByNumber: { baseFeePerGas: `0x${(10n * GWEI).toString(16)}` },
          eth_maxPriorityFeePerGas: `0x${(2n * GWEI).toString(16)}`,
        };
        return Response.json({ jsonrpc: '2.0', id: 1, result: results[method] });
      })
    );
    return estimates;
  }

  it('reads the balance as an exact bigint', async () => {
    stubRpc(123_456_789_012_345_678_901n);
    await expect(fetchEthBalanceWei(FROM)).resolves.toBe(123_456_789_012_345_678_901n);
  });

  it('sends the balance minus the most the fee can be', async () => {
    const estimates = stubRpc(10n ** 18n);
    const quote = await quoteEthMaxSend({ from: FROM, to: TO });
    const maxFeeWei = 21_000n * 22n * GWEI;
    expect(quote).toMatchObject({
      amountWei: 10n ** 18n - maxFeeWei,
      maxFeeWei,
      totalMaxDebitWei: 10n ** 18n,
      gasLimit: 21_000n,
    });
    // An ordinary account needs exactly 21,000 gas, so nothing is estimated.
    expect(estimates).toEqual([]);
  });

  it('estimates a contract recipient with the amount Max sends and keeps the margin', async () => {
    const estimates = stubRpc(10n ** 18n, '0x6080');
    const quote = await quoteEthMaxSend({ from: FROM, to: TO });
    expect(quote.gasLimit).toBe(60_000n);
    expect(quote.totalMaxDebitWei).toBe(10n ** 18n);
    // The final amount is the one last estimated, and its gas fits the limit.
    expect(estimates.at(-1)).toEqual([
      { from: FROM, to: TO, value: `0x${quote.amountWei.toString(16)}` },
    ]);
  });

  it('sizes Max for a recipient that needs a minimum value and more gas for more value', async () => {
    const balance = 10n ** 18n;
    const minimumValue = 10n ** 16n;
    // A payable contract that refuses under 0.01 ETH and spends gas in line with the value.
    const gasFor: GasForValue = (value) =>
      value < minimumValue
        ? { revert: 'execution reverted: below minimum' }
        : 30_000n + value / 10n ** 13n;
    const estimates = stubRpc(balance, '0x6080', undefined, gasFor);
    const quote = await quoteEthMaxSend({ from: FROM, to: TO });

    // A 1 wei probe would have been refused; every probe sent a real amount.
    for (const params of estimates)
      expect(estimateValue(params)).toBeGreaterThanOrEqual(minimumValue);
    const maxFeePerGas = 22n * GWEI;
    expect(quote.maxFeePerGasWei).toBe(maxFeePerGas);
    expect(quote.maxFeeWei).toBe(quote.gasLimit * maxFeePerGas);
    expect(quote.amountWei + quote.maxFeeWei).toBe(balance);
    expect(quote.totalMaxDebitWei).toBe(balance);
    // The returned amount can be sent within the quoted gas limit, margin included.
    const needed = gasFor(quote.amountWei);
    if (typeof needed !== 'bigint') throw new Error('the quoted amount was refused');
    expect((needed * 12_000n + 9_999n) / 10_000n).toBeLessThanOrEqual(quote.gasLimit);
    expect(quote.gasLimit).toBeGreaterThan(21_000n);
  });

  it('refuses Max when the recipient refuses even the whole balance', async () => {
    stubRpc(10n ** 18n, '0x6080', undefined, () => ({ revert: 'execution reverted' }));
    await expect(quoteEthMaxSend({ from: FROM, to: TO })).rejects.toThrow(/execution reverted/);
  });

  it('refuses Max when the gas keeps rising with each recalculated amount', async () => {
    let calls = 0n;
    stubRpc(10n ** 18n, '0x6080', undefined, () => {
      calls += 1n;
      return 50_000n * calls;
    });
    await expect(quoteEthMaxSend({ from: FROM, to: TO })).rejects.toThrow(
      ETH_MAX_GAS_UNSETTLED_MESSAGE
    );
  });

  it('refuses Max while the sender has a pending transaction', async () => {
    stubRpc(10n ** 18n, '0x', { pending: 4, latest: 3 });
    await expect(hasPendingEthTransaction(FROM)).resolves.toBe(true);
    await expect(quoteEthMaxSend({ from: FROM, to: TO })).rejects.toThrow(ETH_MAX_PENDING_MESSAGE);
    stubRpc(10n ** 18n, '0x', { pending: 3, latest: 3 });
    await expect(hasPendingEthTransaction(FROM)).resolves.toBe(false);
  });

  it('refuses a balance at or below the most the fee can be', async () => {
    stubRpc(21_000n * 22n * GWEI);
    await expect(quoteEthMaxSend({ from: FROM, to: TO })).rejects.toThrow(/Not enough ETH/);
  });
});
