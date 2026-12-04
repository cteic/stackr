import { describe, expect, it } from 'vitest';
import {
  getLightningReceiptDisplay,
  getLightningReceiptStatus,
  type LightningReceiptSource,
} from './lightning-receipt-display';

describe('getLightningReceiptDisplay', () => {
  it('formats a sent receipt with a singular amount and a reported zero fee', () => {
    expect(
      getLightningReceiptDisplay({
        direction: 'sent',
        amountSats: 1,
        feeSats: 0,
        timestamp: '2026-12-03T21:00:00.000Z',
      }),
    ).toEqual({
      direction: 'Outgoing',
      amount: '1 sat',
      fee: '0 sats',
      recordedAt: '3 Dec 2026, 21:00:00 UTC',
    });
  });

  it('formats a received receipt with an absent fee', () => {
    expect(
      getLightningReceiptDisplay({
        direction: 'received',
        amountSats: 1234,
        timestamp: '2026-12-03T00:30:00.000Z',
      }),
    ).toEqual({
      direction: 'Incoming',
      amount: '1,234 sats',
      fee: 'Not reported',
      recordedAt: '3 Dec 2026, 00:30:00 UTC',
    });
  });
});

describe('getLightningReceiptStatus', () => {
  it.each<[boolean, LightningReceiptSource | undefined, number, string]>([
    [true, 'import', 2, 'Reading receipt file…'],
    [false, undefined, 0, 'No receipts loaded.'],
    [false, 'example', 5, 'Simulated examples loaded.'],
    [false, 'import', 1, '1 imported receipt.'],
    [false, 'import', 2, '2 imported receipts.'],
  ])('formats reading=%s, source=%s, count=%i', (isReading, source, count, message) => {
    expect(getLightningReceiptStatus(isReading, source, count)).toBe(message);
  });
});
