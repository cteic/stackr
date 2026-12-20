import { privateKeyToAccount } from 'viem/accounts';
import { describe, expect, it } from 'vitest';

import {
  buildHyperliquidPhantomAgentTypedData,
  computeHyperliquidActionHash,
  splitEvmSignature,
  type HyperliquidHashableAction,
} from './hyperliquid-signing.js';
import { buildHyperliquidLimitOrderAction } from './hyperliquid.js';

/*
 * Golden vectors copied from the official Hyperliquid Python SDK,
 * hyperliquid-dex/hyperliquid-python-sdk, file tests/signing_test.py.
 * The SDK prints r and s without leading zeros, so they are compared as numbers.
 */
const SDK_TEST_PRIVATE_KEY = '0x0123456789012345678901234567890123456789012345678901234567890123';
const account = privateKeyToAccount(SDK_TEST_PRIVATE_KEY);

interface ExpectedSignature {
  r: string;
  s: string;
  v: 27 | 28;
}

async function signL1(
  action: HyperliquidHashableAction,
  nonce: number,
  options: { isTestnet: boolean; vaultAddress?: string }
): Promise<ExpectedSignature> {
  const typedData = buildHyperliquidPhantomAgentTypedData(action, nonce, options);
  const signature = await account.signTypedData(typedData);
  return splitEvmSignature(signature);
}

function expectSignature(actual: ExpectedSignature, expected: ExpectedSignature): void {
  expect(BigInt(actual.r)).toBe(BigInt(expected.r));
  expect(BigInt(actual.s)).toBe(BigInt(expected.s));
  expect(actual.v).toBe(expected.v);
}

/** `{"type": "dummy", "num": float_to_int_for_hashing(1000)}` from the SDK tests. */
const DUMMY_ACTION: HyperliquidHashableAction = { type: 'dummy', num: 100_000_000_000 };

describe('Hyperliquid signing golden vectors (Python SDK)', () => {
  it('matches test_phantom_agent_creation_matches_production', () => {
    const action = buildHyperliquidLimitOrderAction({
      assetIndex: 4,
      isBuy: true,
      limitPx: 1670.1,
      size: 0.0147,
      reduceOnly: false,
      tif: 'Ioc',
    });
    expect(computeHyperliquidActionHash(action, 1677777606040)).toBe(
      '0x0fcbeda5ae3c4950a548021552a4fea2226858c4453571bf3f24ba017eac2908'
    );
  });

  it('matches test_l1_action_signing_matches', async () => {
    expectSignature(await signL1(DUMMY_ACTION, 0, { isTestnet: false }), {
      r: '0x53749d5b30552aeb2fca34b530185976545bb22d0b3ce6f62e31be961a59298',
      s: '0x755c40ba9bf05223521753995abb2f73ab3229be8ec921f350cb447e384d8ed8',
      v: 27,
    });
    expectSignature(await signL1(DUMMY_ACTION, 0, { isTestnet: true }), {
      r: '0x542af61ef1f429707e3c76c5293c80d01f74ef853e34b76efffcb57e574f9510',
      s: '0x17b8b32f086e8cdede991f1e2c529f5dd5297cbe8128500e00cbaf766204a613',
      v: 28,
    });
  });

  it('matches test_l1_action_signing_order_matches', async () => {
    const action = buildHyperliquidLimitOrderAction({
      assetIndex: 1,
      isBuy: true,
      limitPx: 100,
      size: 100,
      reduceOnly: false,
      tif: 'Gtc',
    });
    expectSignature(await signL1(action, 0, { isTestnet: false }), {
      r: '0xd65369825a9df5d80099e513cce430311d7d26ddf477f5b3a33d2806b100d78e',
      s: '0x2b54116ff64054968aa237c20ca9ff68000f977c93289157748a3162b6ea940e',
      v: 28,
    });
    expectSignature(await signL1(action, 0, { isTestnet: true }), {
      r: '0x82b2ba28e76b3d761093aaded1b1cdad4960b3af30212b343fb2e6cdfa4e3d54',
      s: '0x6b53878fc99d26047f4d7e8c90eb98955a109f44209163f52d8dc4278cbbd9f5',
      v: 27,
    });
  });

  it('matches test_l1_action_signing_matches_with_vault', async () => {
    const vaultAddress = '0x1719884eb866cb12b2287399b15f7db5e7d775ea';
    expectSignature(await signL1(DUMMY_ACTION, 0, { isTestnet: false, vaultAddress }), {
      r: '0x3c548db75e479f8012acf3000ca3a6b05606bc2ec0c29c50c515066a326239',
      s: '0x4d402be7396ce74fbba3795769cda45aec00dc3125a984f2a9f23177b190da2c',
      v: 28,
    });
    expectSignature(await signL1(DUMMY_ACTION, 0, { isTestnet: true, vaultAddress }), {
      r: '0xe281d2fb5c6e25ca01601f878e4d69c965bb598b88fac58e475dd1f5e56c362b',
      s: '0x7ddad27e9a238d045c035bc606349d075d5c5cd00a6cd1da23ab5c39d4ef0f60',
      v: 27,
    });
  });

  it('matches test_schedule_cancel_action, which has no fields beyond its type', async () => {
    expectSignature(await signL1({ type: 'scheduleCancel' }, 0, { isTestnet: false }), {
      r: '0x6cdfb286702f5917e76cd9b3b8bf678fcc49aec194c02a73e6d4f16891195df9',
      s: '0x6557ac307fa05d25b8d61f21fb8a938e703b3d9bf575f6717ba21ec61261b2a0',
      v: 27,
    });
    expectSignature(
      await signL1({ type: 'scheduleCancel', time: 123456789 }, 0, { isTestnet: true }),
      {
        r: '0x4e4f2dbd4107c69783e251b7e1057d9f2b9d11cee213441ccfa2be63516dc5bc',
        s: '0x706c656b23428c8ba356d68db207e11139ede1670481a9e01ae2dfcdb0e1a678',
        v: 27,
      }
    );
  });

  it('matches test_sub_account_transfer_action, which carries a uint and a bool', async () => {
    const action: HyperliquidHashableAction = {
      type: 'subAccountTransfer',
      subAccountUser: '0x1d9470d4b963f552e6f671a81619d395877bf409',
      isDeposit: true,
      usd: 10,
    };
    expectSignature(await signL1(action, 0, { isTestnet: false }), {
      r: '0x43592d7c6c7d816ece2e206f174be61249d651944932b13343f4d13f306ae602',
      s: '0x71a926cb5c9a7c01c3359ec4c4c34c16ff8107d610994d4de0e6430e5cc0f4c9',
      v: 28,
    });
  });
});
