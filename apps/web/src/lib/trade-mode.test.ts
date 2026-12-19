import { describe, expect, it, vi } from 'vitest';

import {
  canCancelLiveOrders,
  isBuilderFeeApproved,
  isLiveTradeMode,
  marketDataNetwork,
  runLiveSignerAction,
  withPaperMarker,
} from './trade-mode';

const SIGNER = '0xAbCdEf0000000000000000000000000000000001';

describe('runLiveSignerAction', () => {
  it('never invokes the signer in paper mode', async () => {
    const signer = vi.fn(async () => 'signed');
    await expect(runLiveSignerAction('paper', signer)).resolves.toBeNull();
    expect(signer).not.toHaveBeenCalled();
  });

  it.each(['testnet', 'mainnet'] as const)('signs on %s with that network', async (mode) => {
    const signer = vi.fn(async () => 'signed');
    await expect(runLiveSignerAction(mode, signer)).resolves.toBe('signed');
    expect(signer).toHaveBeenCalledWith(mode);
  });
});

describe('canCancelLiveOrders', () => {
  it('hides cancel in paper mode even when the signer owns the account', () => {
    expect(
      canCancelLiveOrders({ mode: 'paper', connectedSigner: SIGNER, viewedAddress: SIGNER })
    ).toBe(false);
  });

  it('hides cancel for an account that is not the connected signer', () => {
    expect(
      canCancelLiveOrders({
        mode: 'mainnet',
        connectedSigner: SIGNER,
        viewedAddress: '0x2222222222222222222222222222222222222222',
      })
    ).toBe(false);
    expect(
      canCancelLiveOrders({ mode: 'mainnet', connectedSigner: null, viewedAddress: SIGNER })
    ).toBe(false);
  });

  it('shows cancel when the viewed account is the signer, ignoring case', () => {
    expect(
      canCancelLiveOrders({
        mode: 'testnet',
        connectedSigner: SIGNER,
        viewedAddress: ` ${SIGNER.toLowerCase()} `,
      })
    ).toBe(true);
  });
});

describe('mode helpers', () => {
  it('treats only testnet and mainnet as live', () => {
    expect(isLiveTradeMode('paper')).toBe(false);
    expect(isLiveTradeMode('testnet')).toBe(true);
    expect(isLiveTradeMode('mainnet')).toBe(true);
  });

  it('reads paper market data from mainnet', () => {
    expect(marketDataNetwork('paper')).toBe('mainnet');
    expect(marketDataNetwork('testnet')).toBe('testnet');
  });

  it('marks paper messages', () => {
    expect(withPaperMarker('Cancelled order #1')).toBe('Cancelled order #1 (paper)');
  });
});

describe('isBuilderFeeApproved', () => {
  it('needs a recorded approval at least as high as the fee charged', () => {
    expect(isBuilderFeeApproved(undefined, 50)).toBe(false);
    expect(isBuilderFeeApproved(0, 0)).toBe(false);
    expect(isBuilderFeeApproved(40, 50)).toBe(false);
    expect(isBuilderFeeApproved(50, 50)).toBe(true);
    expect(isBuilderFeeApproved(100, 50)).toBe(true);
  });
});
