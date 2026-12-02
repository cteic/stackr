import { describe, expect, it } from 'vitest';
import { parsePaymentRecords, summarizePaymentRecords, type PaymentRecord } from './index.js';

function record(overrides: Partial<PaymentRecord> = {}): PaymentRecord {
  return {
    id: 'tool-run-1',
    occurredAt: '2026-12-02T18:00:00Z',
    network: 'regtest',
    serviceOrigin: 'https://api.example.com',
    agentId: null,
    model: null,
    paymentHash: 'a'.repeat(64),
    amountMsat: '100000',
    feeMsat: '1000',
    paymentStatus: 'settled',
    requestStatus: 'succeeded',
    cacheHit: false,
    ...overrides,
  };
}

function parse(input: unknown): PaymentRecord[] {
  return parsePaymentRecords(JSON.stringify(input));
}

describe('payment activity imports', () => {
  it('counts payments even when the purchased resource failed', () => {
    const summary = summarizePaymentRecords(
      parse([
        record({ requestStatus: 'failed' }),
        record({
          id: 'cache',
          cacheHit: true,
          paymentStatus: 'not-paid',
          amountMsat: '0',
          feeMsat: '0',
        }),
        record({
          id: 'refusal',
          requestStatus: 'refused',
          paymentStatus: 'not-paid',
          paymentHash: null,
          amountMsat: '0',
          feeMsat: '0',
        }),
      ]),
    );
    expect(summary).toMatchObject({
      requests: 3,
      payments: 1,
      spentMsat: '101000',
      feesMsat: '1000',
      paidButFailed: 1,
      refused: 1,
      cached: 1,
    });
    expect(summary.byModel).toEqual([{ model: null, payments: 1, spentMsat: '101000' }]);
  });

  it('does not count the same import or payment again', () => {
    const paid = record();
    const summary = summarizePaymentRecords(parse([paid, paid, record({ id: 'retry' })]));
    expect(summary.requests).toBe(2);
    expect(summary.payments).toBe(1);
    expect(summary.spentMsat).toBe('101000');
  });

  it('rejects mixed networks rather than adding test money to real spend', () => {
    expect(() => parse([record(), record({ id: 'real', network: 'mainnet' })])).toThrow(
      'each payment network separately',
    );
    expect(summarizePaymentRecords([record()]).network).toBe('regtest');
    expect(summarizePaymentRecords([record({ network: 'mainnet' })]).network).toBe('mainnet');
  });

  it('preserves integer precision beyond JavaScript safe integers', () => {
    const summary = summarizePaymentRecords(
      parse([record({ amountMsat: '9007199254740993', feeMsat: '7' })]),
    );
    expect(summary.spentMsat).toBe('9007199254741000');
    expect(summary.feesMsat).toBe('7');
  });

  it('attributes only explicitly supplied models', () => {
    const summary = summarizePaymentRecords(
      parse([record(), record({ id: 'named', model: 'model-a', paymentHash: 'b'.repeat(64) })]),
    );
    expect(summary.byModel).toEqual([
      { model: null, payments: 1, spentMsat: '101000' },
      { model: 'model-a', payments: 1, spentMsat: '101000' },
    ]);
  });

  it('keeps disputed model attribution unknown', () => {
    const summary = summarizePaymentRecords(
      parse([record({ model: 'model-a' }), record({ id: 'duplicate', model: 'model-b' })]),
    );
    expect(summary.byModel).toEqual([{ model: null, payments: 1, spentMsat: '101000' }]);
  });

  it('excludes uncertain payments from confirmed spend', () => {
    const summary = summarizePaymentRecords(
      parse([record({ paymentStatus: 'unknown', requestStatus: 'pending' })]),
    );
    expect(summary).toMatchObject({ payments: 0, spentMsat: '0', unknownPayments: 1 });
  });

  it.each([
    { ...record(), preimage: 'do-not-import' },
    { ...record(), authorizationHeader: 'do-not-import' },
    { ...record(), privateKey: 'do-not-import' },
    { ...record(), amountMsat: 100000 },
    { ...record(), amountMsat: '-1' },
    { ...record(), amountMsat: '1.1' },
    { ...record(), amountMsat: '01' },
    { ...record(), amountMsat: '1e3' },
    { ...record(), serviceOrigin: 'https://user:password@api.example.com' },
    { ...record(), serviceOrigin: 'https://api.example.com?key=hidden' },
    { ...record(), serviceOrigin: 'https://api.example.com/private' },
    { ...record(), occurredAt: 'invalid' },
    { ...record(), occurredAt: '2026-02-30T18:00:00Z' },
    { ...record(), paymentHash: null },
    { ...record(), cacheHit: true },
    { ...record(), requestStatus: 'refused' },
    { ...record(), model: undefined },
    { ...record(), model: 'bad\u0000label' },
  ])('rejects invalid or secret-bearing records', invalid => {
    expect(() => parse([invalid])).toThrow();
  });

  it('rejects conflicting duplicate IDs and amounts', () => {
    expect(() => parse([record(), record({ amountMsat: '200000' })])).toThrow('request ID');
    expect(() => parse([record(), record({ id: 'other', amountMsat: '200000' })])).toThrow(
      'payment hash',
    );
  });

  it('rejects oversized and malformed inputs', () => {
    expect(() => parsePaymentRecords(' '.repeat(2_000_001))).toThrow('limit');
    expect(() => parsePaymentRecords('{')).toThrow();
    expect(() => parse({ records: [] })).toThrow();
    expect(() => parse(Array.from({ length: 10_001 }, () => null))).toThrow('10,000');
  });

  it('does not echo malformed JSON contents into an error', () => {
    expect(() => parsePaymentRecords('{"preimage":"secret-do-not-display"')).toThrow(
      'Invalid JSON. Import a JSON array of payment records.',
    );
  });

  it('accepts an empty export', () => {
    expect(summarizePaymentRecords(parse([]))).toMatchObject({
      requests: 0,
      payments: 0,
      spentMsat: '0',
      byModel: [],
    });
  });
});
