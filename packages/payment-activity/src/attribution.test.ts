import { describe, expect, it } from 'vitest';
import {
  attributePayment,
  parsePaymentAttributions,
  type PaymentAttribution,
} from './attribution.js';
import { summarizePaymentRecords, type PaymentRecord } from './index.js';

function claim(overrides: Partial<PaymentAttribution> = {}): PaymentAttribution {
  return {
    version: 1,
    network: 'regtest',
    eventId: '3',
    paymentHash: 'a'.repeat(64),
    agentId: 'research-agent',
    model: 'ollama/qwen-test',
    runId: '11111111-1111-4111-8111-111111111111',
    requestId: '22222222-2222-4222-8222-222222222222',
    recordedAt: '2026-12-03T09:00:00.000Z',
    ...overrides,
  };
}
function payment(overrides: Partial<PaymentRecord> = {}): PaymentRecord {
  return {
    id: 'lnget:3',
    occurredAt: '2026-12-03T09:00:00.000Z',
    network: 'regtest',
    serviceOrigin: 'http://127.0.0.1:18430',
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

describe('runner-reported payment attribution', () => {
  it('joins only the exact network, event and payment hash', () => {
    const claims = parsePaymentAttributions(JSON.stringify(claim()));
    expect(attributePayment(payment(), claims)).toMatchObject({
      agentId: 'research-agent',
      model: 'ollama/qwen-test',
    });
    expect(attributePayment(payment({ id: 'lnget:4' }), claims).model).toBeNull();
    expect(attributePayment(payment({ paymentHash: 'b'.repeat(64) }), claims).model).toBeNull();
    expect(attributePayment(payment({ network: 'signet' }), claims).model).toBeNull();
    expect(attributePayment(payment({ paymentStatus: 'unknown' }), claims).model).toBeNull();
  });
  it('keeps disputed labels unknown without losing or doubling spend', () => {
    const record = attributePayment(payment(), [claim(), claim({ model: 'ollama/other-model' })]);
    expect(record.model).toBeNull();
    expect(record.agentId).toBeNull();
    expect(summarizePaymentRecords([record, record])).toMatchObject({
      payments: 1,
      spentMsat: '101000',
      byModel: [{ model: null, payments: 1, spentMsat: '101000' }],
    });
  });
  it('summarises spend by agent and makes conflicting agent attribution unknown', () => {
    const first = payment({ agentId: 'first', model: 'model-a' });
    const second = payment({
      id: 'lnget:4',
      paymentHash: 'b'.repeat(64),
      agentId: 'second',
      model: 'model-b',
    });
    expect(summarizePaymentRecords([first, second]).byAgent).toEqual([
      { agentId: 'first', payments: 1, spentMsat: '101000' },
      { agentId: 'second', payments: 1, spentMsat: '101000' },
    ]);
    expect(
      summarizePaymentRecords([first, { ...first, id: 'retry', agentId: 'second' }]).byAgent,
    ).toEqual([{ agentId: null, payments: 1, spentMsat: '101000' }]);
  });
  it.each([
    { ...claim(), network: 'mainnet' },
    { ...claim(), model: 'bad label' },
    { ...claim(), eventId: '0' },
    { ...claim(), requestId: 'not-a-uuid' },
    { ...claim(), preimage: 'secret' },
    { ...claim(), recordedAt: '2026-02-30T00:00:00.000Z' },
  ])('rejects invalid or secret-bearing claims', value => {
    expect(() => parsePaymentAttributions(JSON.stringify(value))).toThrow('Invalid attribution');
  });
  it('does not echo malformed source contents', () => {
    expect(() => parsePaymentAttributions('{secret')).toThrow('Invalid attribution record.');
    expect(() => parsePaymentAttributions(' '.repeat(2_000_001))).toThrow('too large');
    expect(parsePaymentAttributions('')).toEqual([]);
  });
});
