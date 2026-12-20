import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  broadcastBtcTx,
  BTC_DUST_THRESHOLD_SATS,
  estimateTaprootVbytes,
  fetchBtcFeeRates,
  fetchBtcUtxos,
  selectBtcUtxos,
  type BtcUtxo,
} from './btc-send.js';

const BTC_ADDRESS = 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr';
const TXID_1 = '75ddabb27b8845f5247975c8a5ba7c6f336c4570708ebe230caf6db5217ae858';
const TXID_2 = 'a1b2c3d4e5f60718293a4b5c6d7e8f90123456789abcdef0123456789abcdef0';
const TXID_3 = 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(response: Response) {
  const fn = vi.fn(() => Promise.resolve(response));
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('estimateTaprootVbytes', () => {
  it('computes Taproot virtual bytes for common input/output counts', () => {
    expect(estimateTaprootVbytes(1, 1)).toBe(111);
    expect(estimateTaprootVbytes(1, 2)).toBe(154);
    expect(estimateTaprootVbytes(2, 2)).toBe(212);
  });
});

describe('fetchBtcUtxos', () => {
  it('fetches and parses UTXOs from Blockstream', async () => {
    const fetchMock = stubFetch(
      Response.json([
        { txid: TXID_1.toUpperCase(), vout: 0, value: 50_000, status: { confirmed: true } },
        { txid: TXID_2, vout: 2, value: 12_345, status: { confirmed: false } },
      ])
    );

    const utxos = await fetchBtcUtxos(BTC_ADDRESS);
    expect(fetchMock).toHaveBeenCalledWith(
      `https://blockstream.info/api/address/${encodeURIComponent(BTC_ADDRESS)}/utxo`
    );
    expect(utxos).toEqual([
      { txid: TXID_1, vout: 0, valueSats: 50_000n, confirmed: true },
      { txid: TXID_2, vout: 2, valueSats: 12_345n, confirmed: false },
    ]);
  });

  it('rejects invalid BTC addresses before fetching', async () => {
    const fetchMock = stubFetch(Response.json([]));
    await expect(fetchBtcUtxos('not-a-btc-address')).rejects.toThrow(/Invalid address/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects on HTTP error or malformed payload', async () => {
    stubFetch(new Response('', { status: 502, statusText: 'Bad Gateway' }));
    await expect(fetchBtcUtxos(BTC_ADDRESS)).rejects.toThrow(
      'Failed to fetch BTC UTXOs: 502 Bad Gateway'
    );

    stubFetch(Response.json([{ txid: 'short', vout: 0, value: 100, status: { confirmed: true } }]));
    await expect(fetchBtcUtxos(BTC_ADDRESS)).rejects.toThrow(/failed validation/);
  });
});

describe('fetchBtcFeeRates', () => {
  it('maps Blockstream fee-estimates keys 2/6/24 with ceil and minimum 1', async () => {
    stubFetch(Response.json({ '2': 18.2, '6': 11.4, '24': 0.4 }));
    await expect(fetchBtcFeeRates()).resolves.toEqual({
      fast: 19,
      medium: 12,
      slow: 1,
    });
  });

  it('uses fallbacks when keys are missing', async () => {
    stubFetch(Response.json({}));
    const rates = await fetchBtcFeeRates();
    expect(rates.fast).toBeGreaterThanOrEqual(1);
    expect(rates.medium).toBeGreaterThanOrEqual(1);
    expect(rates.slow).toBeGreaterThanOrEqual(1);
    expect(rates.fast).toBeGreaterThanOrEqual(rates.medium);
    expect(rates.medium).toBeGreaterThanOrEqual(rates.slow);
  });

  it('rejects on HTTP error', async () => {
    stubFetch(new Response('', { status: 503, statusText: 'Service Unavailable' }));
    await expect(fetchBtcFeeRates()).rejects.toThrow(
      'Failed to fetch BTC fee rates: 503 Service Unavailable'
    );
  });
});

describe('selectBtcUtxos', () => {
  const makeUtxo = (txid: string, valueSats: bigint, confirmed: boolean): BtcUtxo => ({
    txid,
    vout: 0,
    valueSats,
    confirmed,
  });

  it('prefers confirmed UTXOs first and largest-first greedy selection', () => {
    const utxos = [
      makeUtxo(TXID_3, 500_000n, false),
      makeUtxo(TXID_1, 20_000n, true),
      makeUtxo(TXID_2, 80_000n, true),
    ];

    const result = selectBtcUtxos({
      utxos,
      amountSats: 50_000n,
      feeRateSatPerVbyte: 10,
    });

    // 1 input (TXID_2 = 80,000), 2 outputs = 154 vB * 10 = 1,540 fee, change = 28,460
    expect(result.inputs).toEqual([makeUtxo(TXID_2, 80_000n, true)]);
    expect(result.totalInputSats).toBe(80_000n);
    expect(result.feeSats).toBe(1_540n);
    expect(result.changeSats).toBe(28_460n);
  });

  it('falls back to unconfirmed UTXOs when confirmed funds are insufficient', () => {
    const utxos = [makeUtxo(TXID_1, 11_000n, true), makeUtxo(TXID_2, 50_000n, false)];

    const result = selectBtcUtxos({
      utxos,
      amountSats: 40_000n,
      feeRateSatPerVbyte: 10,
    });

    // 2 inputs (11,000 + 50,000 = 61,000), 2 outputs = 212 vB * 10 = 2,120 fee, change = 18,880
    expect(result.inputs.map((u) => u.txid)).toEqual([TXID_1, TXID_2]);
    expect(result.totalInputSats).toBe(61_000n);
    expect(result.feeSats).toBe(2_120n);
    expect(result.changeSats).toBe(18_880n);
  });

  it('drops dust change (< 546 sats) into the fee cleanly', () => {
    // 1 input = 20,000; feeRate = 10 -> 2-output fee = 1,540; amount = 18,000 -> rawChange = 460 < 546
    const result = selectBtcUtxos({
      utxos: [makeUtxo(TXID_1, 20_000n, true)],
      amountSats: 18_000n,
      feeRateSatPerVbyte: 10,
    });

    expect(BTC_DUST_THRESHOLD_SATS).toBe(546n);
    expect(result.changeSats).toBe(0n);
    expect(result.feeSats).toBe(2_000n);
    expect(result.totalInputSats).toBe(20_000n);
  });

  it('allows exact 1-output max spend when change is zero', () => {
    // 1 input = 20,000; 1-output fee = 111 * 10 = 1,110; amount = 18,890 -> exact max spend
    const result = selectBtcUtxos({
      utxos: [makeUtxo(TXID_1, 20_000n, true)],
      amountSats: 18_890n,
      feeRateSatPerVbyte: 10,
    });

    expect(result.changeSats).toBe(0n);
    expect(result.feeSats).toBe(1_110n);
    expect(result.totalInputSats).toBe(20_000n);
  });

  it('throws Insufficient BTC balance when funds cannot cover amount + fee', () => {
    expect(() =>
      selectBtcUtxos({
        utxos: [makeUtxo(TXID_1, 20_000n, true)],
        amountSats: 19_500n,
        feeRateSatPerVbyte: 10,
      })
    ).toThrow('Insufficient BTC balance');

    expect(() =>
      selectBtcUtxos({
        utxos: [],
        amountSats: 1_000n,
        feeRateSatPerVbyte: 10,
      })
    ).toThrow('Insufficient BTC balance');
  });

  it('never spends a small coin that may carry an Ordinal or Rune', () => {
    const result = selectBtcUtxos({
      utxos: [
        makeUtxo(TXID_1, 10_000n, true),
        makeUtxo(TXID_2, 10_001n, true),
        makeUtxo(TXID_3, 50_000n, false),
      ],
      amountSats: 40_000n,
      feeRateSatPerVbyte: 1,
    });

    expect(result.inputs.map((u) => u.txid)).toEqual([TXID_2, TXID_3]);
  });

  it('says how much is held back when only small coins could cover the send', () => {
    expect(() =>
      selectBtcUtxos({
        utxos: [makeUtxo(TXID_1, 10_000n, true), makeUtxo(TXID_2, 546n, true)],
        amountSats: 5_000n,
        feeRateSatPerVbyte: 1,
      })
    ).toThrow(
      'Insufficient BTC balance. 10,546 sats are held back in small coins that may carry Ordinals or Runes.'
    );
  });
});

describe('broadcastBtcTx', () => {
  it('POSTs raw tx hex as text/plain and returns the validated txid', async () => {
    const fetchMock = stubFetch(new Response(`${TXID_1.toUpperCase()}\n`, { status: 200 }));

    const result = await broadcastBtcTx('020000000001deadbeef');
    expect(result).toEqual({ txid: TXID_1 });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://blockstream.info/api/tx',
      expect.objectContaining({
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: '020000000001deadbeef',
      })
    );
  });

  it('rejects malformed raw tx hex before fetching', async () => {
    const fetchMock = stubFetch(new Response(TXID_1));
    await expect(broadcastBtcTx('not-hex!')).rejects.toThrow(/Invalid raw BTC transaction hex/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('throws with upstream error details when Blockstream rejects the tx', async () => {
    stubFetch(
      new Response('bad-txns-inputs-missingorspent', { status: 400, statusText: 'Bad Request' })
    );
    await expect(broadcastBtcTx('deadbeef')).rejects.toThrow(
      'Failed to broadcast BTC transaction: 400 Bad Request — bad-txns-inputs-missingorspent'
    );
  });

  it('rejects when Blockstream returns a non-txid response body', async () => {
    stubFetch(new Response('unexpected-body', { status: 200 }));
    await expect(broadcastBtcTx('deadbeef')).rejects.toThrow(/failed validation/);
  });
});
