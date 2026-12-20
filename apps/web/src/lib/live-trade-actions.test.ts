import type { HyperliquidCancelAction } from '@stackr/services';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { approveLiveBuilderFee, submitLiveHyperliquidAction } from './live-trade-actions';

const signer = vi.hoisted(() => ({
  submit: vi.fn(async () => ({ status: 'ok', response: {} })),
  approve: vi.fn(async () => ({ status: 'ok', response: {} })),
}));

vi.mock('@/lib/hyperliquid-wallet', () => ({
  signAndSubmitHyperliquidAction: signer.submit,
  signAndApproveHyperliquidBuilderFee: signer.approve,
}));

const provider = { request: vi.fn() };
const account = '0x1111111111111111111111111111111111111111';
const cancel: HyperliquidCancelAction = { type: 'cancel', cancels: [{ a: 0, o: 7 }] };

afterEach(() => vi.clearAllMocks());

describe('live trade actions in paper mode', () => {
  it('never asks the wallet to sign an order or cancel', async () => {
    await expect(
      submitLiveHyperliquidAction({ mode: 'paper', provider, account, action: cancel })
    ).resolves.toBeNull();
    expect(signer.submit).not.toHaveBeenCalled();
  });

  it('never asks the wallet to approve a builder fee', async () => {
    await expect(
      approveLiveBuilderFee({
        mode: 'paper',
        provider,
        account,
        builder: account,
        maxFeeRate: '0.05%',
      })
    ).resolves.toBeNull();
    expect(signer.approve).not.toHaveBeenCalled();
  });
});

describe('live trade actions in a live mode', () => {
  it.each([
    ['testnet', true],
    ['mainnet', false],
  ] as const)('signs on %s with isTestnet %s', async (mode, isTestnet) => {
    await submitLiveHyperliquidAction({ mode, provider, account, action: cancel });
    expect(signer.submit).toHaveBeenCalledWith({ provider, account, action: cancel, isTestnet });
  });
});
