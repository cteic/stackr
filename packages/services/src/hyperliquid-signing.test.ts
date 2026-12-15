import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  buildHyperliquidApproveBuilderFeeTypedData,
  buildHyperliquidPhantomAgentTypedData,
  computeHyperliquidActionHash,
  encodeMsgpack,
  HYPERLIQUID_TESTNET_EXCHANGE_URL,
  splitEvmSignature,
  submitHyperliquidApproveBuilderFee,
  submitHyperliquidExchangeAction,
} from './hyperliquid-signing.js';
import { buildHyperliquidLimitOrderAction, HYPERLIQUID_EXCHANGE_URL } from './hyperliquid.js';

describe('hyperliquid-signing', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('encodes canonical msgpack primitives, arrays, and ordered maps', () => {
    expect([...encodeMsgpack(true)]).toEqual([0xc3]);
    expect([...encodeMsgpack(false)]).toEqual([0xc2]);
    expect([...encodeMsgpack(0)]).toEqual([0x00]);
    expect([...encodeMsgpack('na')]).toEqual([0xa2, 0x6e, 0x61]);
    expect([...encodeMsgpack([1, 2])]).toEqual([0x92, 0x01, 0x02]);
    expect([...encodeMsgpack({ a: 0, b: true })]).toEqual([
      0x82, 0xa1, 0x61, 0x00, 0xa1, 0x62, 0xc3,
    ]);
  });

  it('produces deterministic action hashes and distinct mainnet/testnet phantom agents', () => {
    const action = buildHyperliquidLimitOrderAction({
      assetIndex: 0,
      isBuy: true,
      limitPx: 45000,
      size: 0.1,
      reduceOnly: false,
      tif: 'Gtc',
    });
    const nonce = 1_700_000_000_000;

    const hashA = computeHyperliquidActionHash(action, nonce);
    const hashB = computeHyperliquidActionHash(action, nonce);
    const hashVault = computeHyperliquidActionHash(
      action,
      nonce,
      '0x1111111111111111111111111111111111111111'
    );
    expect(hashA).toMatch(/^0x[0-9a-f]{64}$/);
    expect(hashA).toBe(hashB);
    expect(hashVault).not.toBe(hashA);

    const mainnetTd = buildHyperliquidPhantomAgentTypedData(action, nonce);
    const testnetTd = buildHyperliquidPhantomAgentTypedData(action, nonce, { isTestnet: true });
    expect(mainnetTd.domain.chainId).toBe(1337);
    expect(mainnetTd.primaryType).toBe('Agent');
    expect(mainnetTd.message).toEqual({ source: 'a', connectionId: hashA });
    expect(testnetTd.message).toEqual({ source: 'b', connectionId: hashA });
  });

  it('builds Arbitrum EIP-712 ApproveBuilderFee typed data', () => {
    const td = buildHyperliquidApproveBuilderFeeTypedData({
      builder: '0x1111111111111111111111111111111111111111',
      maxFeeRate: '0.05%',
      nonce: 1_700_000_000_000,
    });
    expect(td.domain.chainId).toBe(42161);
    expect(td.primaryType).toBe('HyperliquidTransaction:ApproveBuilderFee');
    expect(td.message.hyperliquidChain).toBe('Mainnet');
    expect(td.message.maxFeeRate).toBe('0.05%');

    expect(() =>
      buildHyperliquidApproveBuilderFeeTypedData({
        builder: 'not-an-address',
        maxFeeRate: '0.05%',
        nonce: 1,
      })
    ).toThrow('valid 0x EVM address');
  });

  it('splits 65-byte ECDSA signatures and normalises v=0/1 to 27/28', () => {
    const r = '11'.repeat(32);
    const s = '22'.repeat(32);
    expect(splitEvmSignature(`0x${r}${s}1b`)).toEqual({
      r: `0x${r}`,
      s: `0x${s}`,
      v: 27,
    });
    expect(splitEvmSignature(`0x${r}${s}01`)).toEqual({
      r: `0x${r}`,
      s: `0x${s}`,
      v: 28,
    });
    expect(() => splitEvmSignature('0x1234')).toThrow('65-byte');
  });

  it('submits signed actions to mainnet or testnet exchange endpoints', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ status: 'ok', response: { type: 'order', data: {} } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      )
    );

    const action = buildHyperliquidLimitOrderAction({
      assetIndex: 0,
      isBuy: true,
      limitPx: 45000,
      size: 0.1,
    });
    const sig = `0x${'aa'.repeat(32)}${'bb'.repeat(32)}1c`;

    const res = await submitHyperliquidExchangeAction({
      action,
      nonce: 1_700_000_000_000,
      signatureHex: sig,
      isTestnet: true,
    });
    expect(res.status).toBe('ok');
    expect(fetchMock).toHaveBeenCalledWith(
      HYPERLIQUID_TESTNET_EXCHANGE_URL,
      expect.objectContaining({ method: 'POST' })
    );

    await submitHyperliquidExchangeAction({
      action,
      nonce: 1_700_000_000_001,
      signatureHex: sig,
      isTestnet: false,
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      HYPERLIQUID_EXCHANGE_URL,
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('attaches validated builder fees on limit orders and submits approveBuilderFee', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ status: 'ok', response: { type: 'default' } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      )
    );

    const action = buildHyperliquidLimitOrderAction({
      assetIndex: 0,
      isBuy: true,
      limitPx: 45000,
      size: 0.1,
      builder: { b: '0xABCDEF1234567890abcdef1234567890ABCDEF12', f: 50 },
    });
    expect(action.builder).toEqual({
      b: '0xabcdef1234567890abcdef1234567890abcdef12',
      f: 50,
    });

    const sig = `0x${'aa'.repeat(32)}${'bb'.repeat(32)}1b`;
    const res = await submitHyperliquidApproveBuilderFee({
      builder: '0xABCDEF1234567890abcdef1234567890ABCDEF12',
      maxFeeRate: '0.05%',
      nonce: 1_700_000_000_005,
      signatureHex: sig,
      isTestnet: true,
    });
    expect(res.status).toBe('ok');
    expect(fetchMock).toHaveBeenCalledWith(
      HYPERLIQUID_TESTNET_EXCHANGE_URL,
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('reports a refused order as an error even though the envelope says ok', async () => {
    const response = {
      type: 'order',
      data: { statuses: [{ error: 'Order must have minimum value of $10.' }] },
    };
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ status: 'ok', response }), {
        headers: { 'content-type': 'application/json' },
      })
    );
    await expect(
      submitHyperliquidExchangeAction({
        action: { type: 'cancel', cancels: [{ a: 0, o: 1 }] },
        nonce: 1_700_000_000_000,
        signatureHex: `0x${'aa'.repeat(32)}${'bb'.repeat(32)}1c`,
      })
    ).resolves.toEqual({ status: 'err', response });
  });
});
