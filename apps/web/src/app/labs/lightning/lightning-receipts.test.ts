import { describe, expect, it } from 'vitest';

import { EXAMPLE_RECEIPTS, parseLightningReceipts } from './lightning-receipts';

const receipt = {
  id: 'demo-purchase-001',
  direction: 'sent',
  amountSats: 21,
  feeSats: 0,
  status: 'paid-no-result',
  timestamp: '2026-12-03T21:00:00.000Z',
  description: 'Bitcoin fee report',
  simulated: true,
};

function file(...receipts: unknown[]): string {
  return JSON.stringify({ version: 1, receipts });
}

describe('Lightning receipt import', () => {
  it('accepts a simulated demo receipt without losing zero fees or failed delivery', () => {
    expect(parseLightningReceipts(file(receipt))).toEqual([receipt]);
  });

  it('sorts recent records first and leaves unknown fees absent', () => {
    const incoming = {
      id: 'incoming',
      direction: 'received',
      amountSats: 500,
      status: 'settled',
      timestamp: '2026-12-04T07:00:00.000Z',
    };
    expect(parseLightningReceipts(file(receipt, incoming))).toEqual([incoming, receipt]);
  });

  it.each([
    { amountSats: -1 },
    { amountSats: 0.1 },
    { amountSats: Number.MAX_SAFE_INTEGER + 1 },
    { feeSats: -1 },
    { status: 'success' },
    { direction: 'unknown' },
    { timestamp: '2026-02-31T21:00:00.000Z' },
    { preimage: 'not-allowed' },
  ])('rejects invalid or undocumented receipt fields (%j)', (patch) => {
    expect(() => parseLightningReceipts(file({ ...receipt, ...patch }))).toThrow('not a valid');
  });

  it('rejects duplicate IDs, unrecognised versions and malformed JSON', () => {
    expect(() => parseLightningReceipts(file(receipt, receipt))).toThrow('same ID');
    expect(() =>
      parseLightningReceipts(JSON.stringify({ version: 2, receipts: [receipt] }))
    ).toThrow('version 1');
    expect(() => parseLightningReceipts('{')).toThrow('not valid JSON');
  });

  it('caps import size before parsing and fixtures match the format', () => {
    expect(() => parseLightningReceipts('x'.repeat(131_073))).toThrow('128 KB');
    expect(parseLightningReceipts(file(...EXAMPLE_RECEIPTS))).toEqual(EXAMPLE_RECEIPTS);
    expect(EXAMPLE_RECEIPTS.every((example) => example.simulated)).toBe(true);
  });
});
