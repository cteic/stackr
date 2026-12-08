import { describe, expect, it } from 'vitest';

import { BtcTransactionSchema, BtcTxidSchema, BtcTxStatusSchema } from './btc-transaction.js';

const TXID = '77d4a41199b50671b598c670735d8f2f8729a1e8eac4487cf999b6a8107b50b4';

describe('BtcTxidSchema', () => {
  it('accepts 64 lowercase hex characters', () => {
    expect(BtcTxidSchema.safeParse(TXID).success).toBe(true);
  });

  it.each(['', TXID.slice(1), TXID.toUpperCase(), `${TXID.slice(0, 63)}z`])(
    'rejects %j',
    (value) => {
      expect(BtcTxidSchema.safeParse(value).success).toBe(false);
    }
  );
});

describe('BtcTxStatusSchema', () => {
  it('requires block fields when confirmed', () => {
    expect(BtcTxStatusSchema.safeParse({ confirmed: true }).success).toBe(false);
  });

  it('accepts a bare unconfirmed status', () => {
    expect(BtcTxStatusSchema.parse({ confirmed: false })).toEqual({ confirmed: false });
  });
});

describe('BtcTransactionSchema', () => {
  it('rejects a negative or fractional sats amount', () => {
    const base = {
      txid: TXID,
      version: 2,
      locktime: 0,
      size: 191,
      weight: 437,
      vsize: 110,
      fee: 36,
      feeRate: 36 / 110,
      inputs: [],
      outputs: [{ index: 0, address: 'bc1q', value: 294, scriptType: 'v0_p2wpkh' }],
      status: { confirmed: false },
      flags: { rbf: true, segwit: true, taproot: false },
    };
    expect(BtcTransactionSchema.safeParse(base).success).toBe(true);
    expect(BtcTransactionSchema.safeParse({ ...base, fee: -1 }).success).toBe(false);
    expect(BtcTransactionSchema.safeParse({ ...base, fee: 1.5 }).success).toBe(false);
  });
});
