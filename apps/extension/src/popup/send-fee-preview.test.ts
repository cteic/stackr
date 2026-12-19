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

  it('computes estimated ETH, SOL, and SUI fees and total debit before confirmation', async () => {
    const ethPreview = await estimateExtensionTransferPreview({
      chain: 'eth',
      amountText: '0.5',
      feeTier: 'medium',
      getEthFeeData: async () => ({
        baseFeePerGasWei: 20_000_000_000n,
        maxPriorityFeePerGasWei: 2_000_000_000n,
        maxFeePerGasWei: 42_000_000_000n,
        gasLimit: 21_000n,
        estimatedFeeWei: 462_000_000_000_000n,
        maxFeeWei: 882_000_000_000_000n,
      }),
    });
    expect(ethPreview.feeLabel).toBe('0.000462 ETH (max 0.000882 ETH)');
    expect(ethPreview.totalDebitLabel).toBe('0.500462 ETH');

    const solPreview = await estimateExtensionTransferPreview({
      chain: 'sol',
      amountText: '2.5',
      feeTier: 'medium',
    });
    expect(solPreview.feeLabel).toBe('0.000005 SOL (5000 lamports)');
    expect(solPreview.totalDebitLabel).toBe('2.500005 SOL');

    const suiPreview = await estimateExtensionTransferPreview({
      chain: 'sui',
      amountText: '4',
      feeTier: 'medium',
      getSuiFeeEstimate: async () => ({
        referenceGasPriceMist: 750n,
        estimatedFeeMist: 2_000_000n,
        gasBudgetMist: 10_000_000n,
      }),
    });
    expect(suiPreview.feeLabel).toBe('~0.002 SUI (max 0.01 SUI)');
    expect(suiPreview.totalDebitLabel).toBe('~4.002 SUI');
  });

  it('rejects invalid amounts and unavailable fee estimators across all chains', async () => {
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

    await expect(
      estimateExtensionTransferPreview({
        chain: 'eth',
        amountText: '1',
        feeTier: 'medium',
        getEthFeeData: async () => ({
          baseFeePerGasWei: 0n,
          maxPriorityFeePerGasWei: 0n,
          maxFeePerGasWei: 0n,
          gasLimit: 21_000n,
          estimatedFeeWei: -1n,
          maxFeeWei: 0n,
        }),
      })
    ).rejects.toThrow(/valid ETH gas fee/);

    await expect(
      estimateExtensionTransferPreview({
        chain: 'sol',
        amountText: '1',
        feeTier: 'medium',
        getSolFeeLamports: async () => -1n,
      })
    ).rejects.toThrow(/valid SOL transfer fee/);

    await expect(
      estimateExtensionTransferPreview({
        chain: 'sui',
        amountText: '1',
        feeTier: 'medium',
        getSuiFeeEstimate: async () => ({
          referenceGasPriceMist: 0n,
          estimatedFeeMist: -1n,
          gasBudgetMist: 10n,
        }),
      })
    ).rejects.toThrow(/valid SUI gas estimate/);
  });
});
