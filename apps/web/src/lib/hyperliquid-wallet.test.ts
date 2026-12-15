import { buildHyperliquidLimitOrderAction } from '@stackr/services';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  connectInjectedEvmAccount,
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
