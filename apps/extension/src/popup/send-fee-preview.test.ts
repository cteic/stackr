import { describe, expect, it } from 'vitest';

import { estimateExtensionTransferPreview, formatBaseUnitsExact } from './send-fee-preview.js';

describe('estimateExtensionTransferPreview', () => {
  it('formats exact BigInt base units without float rounding', () => {
    expect(formatBaseUnitsExact(100_000_000n, 8)).toBe('1');
    expect(formatBaseUnitsExact(100_500n, 8)).toBe('0.001005');
    expect(formatBaseUnitsExact(180n, 6)).toBe('0.00018');
  });

  it('computes estimated BTC fee and total debit before confirmation', async () => {
    const preview = await estimateExtensionTransferPreview({
      chain: 'btc',
      amountText: '0.001',
      feeTier: 'medium',
      getBtcFeeRates: async () => ({ slow: 2, medium: 10, fast: 20 }),
    });

    expect(preview.feeLabel).toContain('10 sat/vB');
    expect(preview.feeLabel).toContain('sats');
    expect(preview.totalDebitLabel).toMatch(/^0\.001\d+ BTC$/);
  });

  it('computes estimated STX fee and total debit before confirmation', async () => {
    const preview = await estimateExtensionTransferPreview({
      chain: 'stx',
      amountText: '12.5',
      feeTier: 'medium',
      getStxFeeMicroStx: async () => 45_000n,
    });

    expect(preview.feeLabel).toBe('0.045 STX (45000 uSTX)');
    expect(preview.totalDebitLabel).toBe('12.545 STX');
  });

  it('rejects invalid amounts and unavailable fee estimators', async () => {
    await expect(
      estimateExtensionTransferPreview({
        chain: 'btc',
        amountText: '0',
        feeTier: 'fast',
        getBtcFeeRates: async () => ({ slow: 1, medium: 2, fast: 3 }),
      })
    ).rejects.toThrow(/positive BTC amount/);

    await expect(
      estimateExtensionTransferPreview({
        chain: 'stx',
        amountText: '1',
        feeTier: 'medium',
        getStxFeeMicroStx: async () => {
          throw new Error('hiro offline');
        },
      })
    ).rejects.toThrow('hiro offline');
  });
});
