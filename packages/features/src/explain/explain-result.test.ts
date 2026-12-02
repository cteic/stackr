import { describe, expect, it } from 'vitest';

import { isExplainResult, isIntegerString } from './explain-result.js';
import { coffeeInvoiceResult, segwitTransactionResult } from './fixtures/results.js';

type Mutation = (result: Record<string, unknown>) => void;

function section(result: Record<string, unknown>, key: string): Record<string, unknown> {
  const value = result[key];
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${key} is not an object`);
  }
  return { ...value };
}

function withInvoice(change: (invoice: Record<string, unknown>) => void): Mutation {
  return result => {
    const invoice = section(result, 'invoice');
    change(invoice);
    result.invoice = invoice;
  };
}

function withTransaction(change: (transaction: Record<string, unknown>) => void): Mutation {
  return result => {
    const transaction = section(result, 'transaction');
    change(transaction);
    result.transaction = transaction;
  };
}

describe('isExplainResult', () => {
  it('accepts the invoice and transaction results Go sends', () => {
    expect(isExplainResult(coffeeInvoiceResult())).toBe(true);
    expect(isExplainResult(segwitTransactionResult())).toBe(true);
  });

  it.each([null, undefined, 'invoice', 42, [], {}])('rejects %j', value => {
    expect(isExplainResult(value)).toBe(false);
  });

  const invoiceBreaks: [string, Mutation][] = [
    ['an unknown kind', r => (r.kind = 'psbt')],
    ['no headline', r => delete r.headline],
    ['a blank headline', r => (r.headline = '   ')],
    ['a numeric headline', r => (r.headline = 42)],
    ['a transaction alongside the invoice', r => (r.transaction = {})],
    ['a numeric amount, which could lose precision', withInvoice(i => (i.amount_msat = 250000000))],
    ['a fractional amount string', withInvoice(i => (i.amount_msat = '2.5'))],
    ['no description and no hash', withInvoice(i => delete i.description)],
    ['both a description and a hash', withInvoice(i => (i.description_hash = 'ab'.repeat(32)))],
    ['a short payment hash', withInvoice(i => (i.payment_hash = 'abcd'))],
    ['an uppercase payee', withInvoice(i => (i.payee = String(i.payee).toUpperCase()))],
    ['a bad timestamp', withInvoice(i => (i.created_at = 'yesterday'))],
    ['a negative expiry', withInvoice(i => (i.expiry_seconds = -1))],
    ['an unsafe integer', withInvoice(i => (i.route_hints = 2 ** 53))],
    ['expired as a string', withInvoice(i => (i.expired = 'true'))],
    [
      'a malformed feature',
      withInvoice(i => (i.features = [{ bit: '8', name: 'x', required: true }])),
    ],
    ['a numeric fallback address', withInvoice(i => (i.fallback_address = 1))],
  ];
  it.each(invoiceBreaks)('rejects an invoice with %s', (_name, mutate) => {
    const result = coffeeInvoiceResult();
    mutate(result);
    expect(isExplainResult(result)).toBe(false);
  });

  const transactionBreaks: [string, Mutation][] = [
    ['an invoice alongside the transaction', r => (r.invoice = {})],
    ['a numeric total', withTransaction(t => (t.total_out_sats = 999996600))],
    ['a txid with odd length', withTransaction(t => (t.txid = 'abc'))],
    ['a fractional weight', withTransaction(t => (t.weight = 677.5))],
    ['an unknown locktime status', withTransaction(t => (t.locktime_status = 'locked'))],
    ['no locktime status', withTransaction(t => delete t.locktime_status)],
    ['an empty locktime meaning', withTransaction(t => (t.locktime_meaning = ''))],
    ['coinbase as a string', withTransaction(t => (t.coinbase = 'false'))],
    ['inputs that are not an array', withTransaction(t => (t.inputs = {}))],
    ['an input without a sequence', withTransaction(t => (t.inputs = [{ outpoint: 'x:0' }]))],
    [
      'an output with a numeric value',
      withTransaction(t => (t.outputs = [{ value_sats: 1, script_hex: '', script_type: 'P2PKH' }])),
    ],
    [
      'an output with non-hex script',
      withTransaction(
        t => (t.outputs = [{ value_sats: '1', script_hex: 'zz', script_type: 'P2PKH' }]),
      ),
    ],
  ];
  it.each(transactionBreaks)('rejects a transaction with %s', (_name, mutate) => {
    const result = segwitTransactionResult();
    mutate(result);
    expect(isExplainResult(result)).toBe(false);
  });

  it('accepts an invoice with no amount and a description hash', () => {
    const result = coffeeInvoiceResult();
    withInvoice(invoice => {
      delete invoice.amount_msat;
      delete invoice.description;
      invoice.description_hash = 'ab'.repeat(32);
    })(result);
    expect(isExplainResult(result)).toBe(true);
  });
});

describe('isIntegerString', () => {
  it.each([
    ['0', true],
    ['18446744073709551615', true],
    ['-1', true],
    ['01', false],
    ['1e3', false],
    ['', false],
    [' 1', false],
  ])('%j is %s', (value, expected) => {
    expect(isIntegerString(value)).toBe(expected);
  });
});
