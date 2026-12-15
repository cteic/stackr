import { buildHyperliquidLimitOrderAction } from '@stackr/services';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  connectInjectedEvmAccount,
  resolveConfiguredHyperliquidBuilder,
  signAndApproveHyperliquidBuilderFee,
  signAndSubmitHyperliquidAction,
  type Eip1193Provider,
} from './hyperliquid-wallet';

describe('hyperliquid-wallet', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('connects an injected EIP-1193 account and rejects malformed responses', async () => {
    const good: Eip1193Provider = {
      request: vi.fn().mockResolvedValue(['0x1111111111111111111111111111111111111111']),
    };
    await expect(connectInjectedEvmAccount(good)).resolves.toBe(
      '0x1111111111111111111111111111111111111111'
    );

    const bad: Eip1193Provider = {
      request: vi.fn().mockResolvedValue([]),
    };
    await expect(connectInjectedEvmAccount(bad)).rejects.toThrow('valid 0x EVM account');
  });

  it('requests eth_signTypedData_v4 and posts the signed order to Hyperliquid exchange', async () => {
    const sig = `0x${'11'.repeat(32)}${'22'.repeat(32)}1b`;
    const provider: Eip1193Provider = {
      request: vi.fn().mockResolvedValue(sig),
    };
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ status: 'ok', response: { type: 'order', data: {} } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const action = buildHyperliquidLimitOrderAction({
      assetIndex: 0,
      isBuy: true,
      limitPx: 45000,
      size: 0.05,
    });

    const result = await signAndSubmitHyperliquidAction({
      provider,
      account: '0x1111111111111111111111111111111111111111',
      action,
      isTestnet: true,
      nonce: 1_700_000_000_000,
    });

    expect(result.status).toBe('ok');
    expect(provider.request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'eth_signTypedData_v4',
      })
    );
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.hyperliquid-testnet.xyz/exchange',
      expect.objectContaining({ method: 'POST' })
    );
  });
});

describe('resolveConfiguredHyperliquidBuilder', () => {
  const builder = '0xABCDEF1234567890abcdef1234567890ABCDEF12';
  afterEach(() => vi.unstubAllEnvs());

  it('stays off unless a valid builder address is configured', () => {
    vi.stubEnv('NEXT_PUBLIC_HYPERLIQUID_BUILDER_ADDRESS', '');
    expect(resolveConfiguredHyperliquidBuilder()).toBeNull();
    vi.stubEnv('NEXT_PUBLIC_HYPERLIQUID_BUILDER_ADDRESS', '0x123');
    expect(resolveConfiguredHyperliquidBuilder()).toBeNull();
  });

  it.each([
    ['50', 50, '0.05%'],
    ['100', 100, '0.1%'],
    ['0', 0, '0%'],
    ['101', 50, '0.05%'],
    ['-1', 50, '0.05%'],
    ['abc', 50, '0.05%'],
  ])('asks approval for exactly the fee it charges: %s', (configured, fee, maxFeeRate) => {
    vi.stubEnv('NEXT_PUBLIC_HYPERLIQUID_BUILDER_ADDRESS', builder);
    vi.stubEnv('NEXT_PUBLIC_HYPERLIQUID_BUILDER_FEE_TENTHS_BPS', configured);
    expect(resolveConfiguredHyperliquidBuilder()).toEqual({
      config: { b: builder.toLowerCase(), f: fee },
      maxFeeRate,
    });
  });
});

describe('signAndApproveHyperliquidBuilderFee', () => {
  const account = '0x1111111111111111111111111111111111111111';
  const builder = '0xabcdef1234567890abcdef1234567890abcdef12';
  afterEach(() => vi.restoreAllMocks());

  it('signs and submits the same fee terms', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ status: 'ok', response: { type: 'default' } }), {
        headers: { 'content-type': 'application/json' },
      })
    );
    const request = vi.fn((_args: { method: string; params?: unknown[] }) =>
      Promise.resolve(`0x${'aa'.repeat(32)}${'bb'.repeat(32)}1b`)
    );
    await signAndApproveHyperliquidBuilderFee({
      provider: { request },
      account,
      builder,
      maxFeeRate: '0.05%',
      isTestnet: true,
      nonce: 1_700_000_000_000,
    });
    const terms = { maxFeeRate: '0.05%', builder, hyperliquidChain: 'Testnet' };
    const [signer, payload] = request.mock.calls[0]?.[0].params ?? [];
    expect(signer).toBe(account);
    expect(JSON.parse(String(payload))).toMatchObject({ message: terms });
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({ action: terms });
  });

  it('submits nothing when the wallet returns no signature', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    await expect(
      signAndApproveHyperliquidBuilderFee({
        provider: { request: () => Promise.resolve(null) },
        account,
        builder,
        maxFeeRate: '0.05%',
        isTestnet: true,
      })
    ).rejects.toThrow('did not return a signature');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
