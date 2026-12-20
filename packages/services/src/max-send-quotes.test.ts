import { afterEach, describe, expect, it, vi } from 'vitest';

import { planBtcSendFromQuote, quoteBtcMaxSend } from './btc-send-quote.js';
import type { BtcUtxo } from './btc-send.js';
import { formatOutpoint, type BtcCoinAsset, type UtxoIndexResult } from './btc-utxo-protection.js';
import { fetchEthBalanceWei, quoteEthMaxSend } from './eth-send.js';
import { fetchStxSpendableMicroStx, quoteStxMaxSend } from './stx-send.js';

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

  function stubHiro(balance: { balance: string; locked: string }, feePerByte = '1') {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = urlOf(input);
        if (url.endsWith('/v2/fees/transfer')) return new Response(feePerByte);
        if (url.endsWith('/stx')) return Response.json({ ...balance, total_sent: '0' });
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
    stubHiro({ balance: '0', locked: '0' }, '2');
    await expect(quoteStxMaxSend({ spendableMicroStx: 2_500_000n })).resolves.toEqual({
      amountMicroStx: 2_499_640n,
      feeMicroStx: 360n,
      totalDebitMicroStx: 2_500_000n,
    });
  });

  it('refuses a balance that only covers the fee, and a fee over half the amount', async () => {
    stubHiro({ balance: '0', locked: '0' });
    await expect(quoteStxMaxSend({ spendableMicroStx: 180n })).rejects.toThrow(/Not enough STX/);
    await expect(quoteStxMaxSend({ spendableMicroStx: 300n })).rejects.toThrow(/more than half/);
  });
});

describe('ETH max send', () => {
  const FROM = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94';
  const TO = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
  const GWEI = 1_000_000_000n;

  function stubRpc(balanceWei: bigint, code = '0x') {
    const estimates: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
        const body: unknown = JSON.parse(String(init?.body ?? '{}'));
        const method =
          typeof body === 'object' && body !== null && 'method' in body ? String(body.method) : '';
        if (method === 'eth_estimateGas' && typeof body === 'object' && body !== null) {
          estimates.push('params' in body ? body.params : null);
        }
        const results: Record<string, unknown> = {
          eth_chainId: '0x1',
          eth_getBalance: `0x${balanceWei.toString(16)}`,
          eth_getCode: code,
          eth_estimateGas: `0x${(50_000).toString(16)}`,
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
    stubRpc(10n ** 18n);
    const quote = await quoteEthMaxSend({ from: FROM, to: TO });
    const maxFeeWei = 21_000n * 22n * GWEI;
    expect(quote).toMatchObject({
      amountWei: 10n ** 18n - maxFeeWei,
      maxFeeWei,
      totalMaxDebitWei: 10n ** 18n,
      gasLimit: 21_000n,
    });
  });

  it('estimates a contract recipient with a 1 wei value and keeps the margin', async () => {
    const estimates = stubRpc(10n ** 18n, '0x6080');
    const quote = await quoteEthMaxSend({ from: FROM, to: TO });
    expect(quote.gasLimit).toBe(60_000n);
    expect(quote.totalMaxDebitWei).toBe(10n ** 18n);
    expect(estimates).toEqual([[{ from: FROM, to: TO, value: '0x1' }]]);
  });

  it('refuses a balance at or below the most the fee can be', async () => {
    stubRpc(21_000n * 22n * GWEI);
    await expect(quoteEthMaxSend({ from: FROM, to: TO })).rejects.toThrow(/Not enough ETH/);
  });
});
