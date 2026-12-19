import { describe, expect, it } from 'vitest';

import {
  BTC_HEURISTIC_PROTECTION_NOTICE,
  BtcFeeGuardError,
  classifyBtcUtxosForSend,
  planBtcSendFromQuote,
  quoteBtcSend,
} from './btc-send-quote.js';
import type { BtcUtxo } from './btc-send.js';
import {
  BtcAssetVerificationError,
  formatOutpoint,
  type UtxoIndexResult,
} from './btc-utxo-protection.js';

const TX = (n: number) => n.toString(16).padStart(64, '0');
const RECIPIENT_P2TR = 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr';
const RECIPIENT_P2WPKH = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';

function utxo(n: number, valueSats: bigint, confirmed = true): BtcUtxo {
  return { txid: TX(n), vout: 0, valueSats, confirmed };
}

const UNCONFIGURED: UtxoIndexResult = { status: 'unconfigured', reason: 'no indexer' };
const FAILED: UtxoIndexResult = { status: 'failed', reason: 'indexer HTTP 500' };

function verified(utxos: readonly BtcUtxo[]): UtxoIndexResult {
  return {
    status: 'verified',
    provider: 'ord',
    coversUnconfirmed: false,
    byOutpoint: new Map(utxos.map((u) => [formatOutpoint(u.txid, u.vout), []])),
  };
}

describe('quoteBtcSend', () => {
  it('returns fee, fee rate, inputs, change and total debit from the real selection', () => {
    const utxos = [utxo(1, 200_000n)];
    const quote = quoteBtcSend({
      utxos,
      indexResult: verified(utxos),
      recipient: RECIPIENT_P2WPKH,
      amountSats: 100_000n,
      feeRateSatPerVbyte: 5,
    });
    // 1 input, 2 outputs: ceil(10.5 + 57.5 + 86) = 154 vB at 5 sat/vB.
    expect(quote).toMatchObject({
      feeSats: 770n,
      feeRateSatPerVbyte: 5,
      inputCount: 1,
      changeSats: 99_230n,
      totalDebitSats: 100_770n,
      protectionMode: 'verified',
      protectionIsHeuristic: false,
      protectionNotice: null,
    });
  });

  it('refuses dust: 546 sats for most addresses, 330 for P2TR', () => {
    const utxos = [utxo(1, 200_000n)];
    const base = { utxos, indexResult: verified(utxos), feeRateSatPerVbyte: 1 };
    expect(() => quoteBtcSend({ ...base, recipient: RECIPIENT_P2WPKH, amountSats: 545n })).toThrow(
      /at least 546 sats/
    );
    expect(() => quoteBtcSend({ ...base, recipient: RECIPIENT_P2TR, amountSats: 329n })).toThrow(
      /at least 330 sats/
    );
  });

  it('refuses a fee rate above the 1,000 sat/vB safety cap', () => {
    const utxos = [utxo(1, 50_000_000n)];
    expect(() =>
      quoteBtcSend({
        utxos,
        indexResult: verified(utxos),
        recipient: RECIPIENT_P2WPKH,
        amountSats: 10_000_000n,
        feeRateSatPerVbyte: 5_000,
      })
    ).toThrow(BtcFeeGuardError);
  });

  it('refuses a fee above half of the amount', () => {
    const utxos = [utxo(1, 200_000n)];
    expect(() =>
      quoteBtcSend({
        utxos,
        indexResult: verified(utxos),
        recipient: RECIPIENT_P2WPKH,
        amountSats: 1_000n,
        feeRateSatPerVbyte: 10,
      })
    ).toThrow(/more than 50% of the amount/);
  });

  it('uses the size rule when no indexer is configured, and says so', () => {
    const utxos = [utxo(1, 9_000n), utxo(2, 500_000n, false), utxo(3, 80_000n)];
    const quote = quoteBtcSend({
      utxos,
      indexResult: UNCONFIGURED,
      recipient: RECIPIENT_P2WPKH,
      amountSats: 50_000n,
      feeRateSatPerVbyte: 2,
    });
    expect(quote.inputs.map((u) => u.txid)).toEqual([TX(3)]);
    expect(quote).toMatchObject({
      protectionMode: 'heuristic',
      protectionIsHeuristic: true,
      protectionNotice: BTC_HEURISTIC_PROTECTION_NOTICE,
    });
  });

  it('never spends unconfirmed or small coins under the size rule', () => {
    const utxos = [utxo(1, 9_000n), utxo(2, 500_000n, false)];
    expect(() =>
      quoteBtcSend({
        utxos,
        indexResult: UNCONFIGURED,
        recipient: RECIPIENT_P2WPKH,
        amountSats: 1_000n,
        feeRateSatPerVbyte: 1,
      })
    ).toThrow(/Insufficient BTC balance/);
  });

  it('stays fail-closed when a configured indexer fails', () => {
    const utxos = [utxo(1, 500_000n)];
    expect(() =>
      quoteBtcSend({
        utxos,
        indexResult: FAILED,
        recipient: RECIPIENT_P2WPKH,
        amountSats: 10_000n,
        feeRateSatPerVbyte: 1,
      })
    ).toThrow(BtcAssetVerificationError);
  });
});

describe('planBtcSendFromQuote', () => {
  const utxos = [utxo(1, 200_000n), utxo(2, 150_000n)];
  const quote = quoteBtcSend({
    utxos,
    indexResult: verified(utxos),
    recipient: RECIPIENT_P2WPKH,
    amountSats: 100_000n,
    feeRateSatPerVbyte: 5,
  });

  it('signs exactly the quoted inputs, so the fee equals the preview', () => {
    const plan = planBtcSendFromQuote({ quote, utxos, indexResult: verified(utxos) });
    expect(plan).toMatchObject({ feeSats: quote.feeSats, maxFeeSats: quote.feeSats });
    expect(plan.inputs).toEqual(quote.inputs);
  });

  it('refuses when a quoted coin is gone', () => {
    const remaining = [utxo(2, 150_000n)];
    expect(() =>
      planBtcSendFromQuote({ quote, utxos: remaining, indexResult: verified(remaining) })
    ).toThrow(/no longer available/);
  });

  it('refuses when the indexer now flags a quoted coin', () => {
    const flagged: UtxoIndexResult = {
      status: 'verified',
      provider: 'ord',
      coversUnconfirmed: false,
      byOutpoint: new Map([
        [formatOutpoint(TX(1), 0), [{ kind: 'inscription', id: 'i0', label: 'Inscription' }]],
        [formatOutpoint(TX(2), 0), []],
      ]),
    };
    expect(() => planBtcSendFromQuote({ quote, utxos, indexResult: flagged })).toThrow(
      /now protected/
    );
  });

  it('refuses when the actual fee is above the approved maximum', () => {
    expect(() =>
      planBtcSendFromQuote({
        quote,
        utxos,
        indexResult: verified(utxos),
        maxFeeSats: quote.feeSats - 1n,
      })
    ).toThrow(BtcFeeGuardError);
  });

  it('requires the heuristic notice to be acknowledged for every send', () => {
    const heuristicQuote = quoteBtcSend({
      utxos,
      indexResult: UNCONFIGURED,
      recipient: RECIPIENT_P2WPKH,
      amountSats: 100_000n,
      feeRateSatPerVbyte: 5,
    });
    expect(() =>
      planBtcSendFromQuote({ quote: heuristicQuote, utxos, indexResult: UNCONFIGURED })
    ).toThrow(/Acknowledge/);
    expect(() =>
      planBtcSendFromQuote({
        quote: heuristicQuote,
        utxos,
        indexResult: UNCONFIGURED,
        heuristicAcknowledged: true,
      })
    ).not.toThrow();
  });

  it('refuses when protection changed between quote and send', () => {
    expect(() => planBtcSendFromQuote({ quote, utxos, indexResult: UNCONFIGURED })).toThrow(
      /protection changed/
    );
    expect(() => planBtcSendFromQuote({ quote, utxos, indexResult: FAILED })).toThrow(
      BtcAssetVerificationError
    );
  });
});

describe('classifyBtcUtxosForSend', () => {
  it('holds back small and unconfirmed coins under the size rule', () => {
    const utxos = [utxo(1, 10_000n), utxo(2, 50_000n, false), utxo(3, 10_001n)];
    const view = classifyBtcUtxosForSend({ utxos, indexResult: UNCONFIGURED });
    expect(view.protectionMode).toBe('heuristic');
    expect(view.spendable.map((u) => u.txid)).toEqual([TX(3)]);
    expect(view.protected.map((p) => p.utxo.txid)).toEqual([TX(1), TX(2)]);
  });

  it('marks a failed indexer as unavailable with nothing spendable', () => {
    const view = classifyBtcUtxosForSend({ utxos: [utxo(1, 50_000n)], indexResult: FAILED });
    expect(view.protectionMode).toBe('unavailable');
    expect(view.spendable).toEqual([]);
  });
});
