import {
  BtcAssetVerificationError,
  formatOutpoint,
  type BtcUtxoAssetIndexer,
} from '@stackr/services';
import { createSigner, type SecureStorage } from '@stackr/signer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  executeExtensionBtcSend,
  executeExtensionProtectedCoinTransfer,
  executeExtensionStxSend,
  parseDecimalBaseUnits,
} from './send.js';

const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

function createMemoryStorage(): SecureStorage {
  const map = new Map<string, string>();
  return {
    get: async (key) => map.get(key) ?? null,
    set: async (key, value) => {
      map.set(key, value);
    },
    delete: async (key) => {
      map.delete(key);
    },
  };
}

describe('extension send helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('parses decimal amounts into exact BigInt base units without floats', () => {
    expect(parseDecimalBaseUnits('1', 8)).toBe(100_000_000n);
    expect(parseDecimalBaseUnits('0.00000001', 8)).toBe(1n);
    expect(parseDecimalBaseUnits('0.1', 8)).toBe(10_000_000n);
    expect(parseDecimalBaseUnits('21000000.12345678', 8)).toBe(2_100_000_012_345_678n);
    expect(parseDecimalBaseUnits('.5', 6)).toBe(500_000n);
    expect(parseDecimalBaseUnits(' 12.34 ', 6)).toBe(12_340_000n);
    expect(parseDecimalBaseUnits('0', 8)).toBe(0n);

    expect(parseDecimalBaseUnits('', 8)).toBeNull();
    expect(parseDecimalBaseUnits('-1', 8)).toBeNull();
    expect(parseDecimalBaseUnits('1.123456789', 8)).toBeNull();
    expect(parseDecimalBaseUnits('1e-5', 8)).toBeNull();
    expect(parseDecimalBaseUnits('1.2.3', 8)).toBeNull();
    expect(parseDecimalBaseUnits('abc', 6)).toBeNull();
    expect(parseDecimalBaseUnits('1', -1)).toBeNull();
  });

  it('builds, signs, and broadcasts a Taproot BTC send end-to-end', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const sender = await signer.getAccount('btc', 0);
    const recipient = (await signer.getAccount('btc', 1)).address;
    const expectedTxid = 'a'.repeat(64);
    let broadcastBody = '';

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith(`/address/${encodeURIComponent(sender.address)}/utxo`)) {
        return new Response(
          JSON.stringify([
            {
              txid: '1'.repeat(64),
              vout: 0,
              value: 200_000,
              status: { confirmed: true },
            },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url.endsWith('/fee-estimates')) {
        return new Response(JSON.stringify({ '2': 12, '6': 6, '24': 2 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/tx') && init?.method === 'POST') {
        broadcastBody = String(init.body ?? '');
        return new Response(expectedTxid, { status: 200 });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    const verifiedIndexer: BtcUtxoAssetIndexer = {
      provider: 'ord',
      fetchAddressUtxoAssets: async () => ({
        status: 'verified',
        provider: 'ord',
        coversUnconfirmed: false,
        byOutpoint: new Map([[formatOutpoint('1'.repeat(64), 0), []]]),
      }),
    };

    const result = await executeExtensionBtcSend({
      signer,
      recipient,
      amountText: '0.001',
      feeTier: 'medium',
      indexer: verifiedIndexer,
    });

    expect(result.txid).toBe(expectedTxid);
    expect(BigInt(result.feeSats)).toBeGreaterThan(0n);
    expect(broadcastBody).toMatch(/^[0-9a-f]+$/i);
    expect(broadcastBody.length).toBeGreaterThan(100);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // Without a configured indexer, BTC send stops before signing (fail-closed).
    await expect(
      executeExtensionBtcSend({
        signer,
        recipient,
        amountText: '0.001',
        feeTier: 'medium',
      })
    ).rejects.toBeInstanceOf(BtcAssetVerificationError);

    // Moving a single protected coin uses a separate cardinal coin for fees.
    const protectedTxid = '2'.repeat(64);
    const cardinalTxid = '3'.repeat(64);
    fetchMock.mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith(`/address/${encodeURIComponent(sender.address)}/utxo`)) {
        return new Response(
          JSON.stringify([
            { txid: protectedTxid, vout: 0, value: 546, status: { confirmed: true } },
            { txid: cardinalTxid, vout: 0, value: 80_000, status: { confirmed: true } },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url.endsWith('/fee-estimates')) {
        return new Response(JSON.stringify({ '6': 6 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/tx') && init?.method === 'POST') {
        return new Response(expectedTxid, { status: 200 });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });
    const moved = await executeExtensionProtectedCoinTransfer({
      signer,
      protectedCoin: { txid: protectedTxid, vout: 0, valueSats: 546n, confirmed: true },
      recipient,
      feeTier: 'medium',
      indexer: {
        provider: 'ord',
        fetchAddressUtxoAssets: async () => ({
          status: 'verified',
          provider: 'ord',
          coversUnconfirmed: false,
          byOutpoint: new Map([
            [
              formatOutpoint(protectedTxid, 0),
              [{ kind: 'inscription', id: 'ins-1', label: 'Inscription #1' }],
            ],
            [formatOutpoint(cardinalTxid, 0), []],
          ]),
        }),
      },
    });
    expect(moved.txid).toBe(expectedTxid);

    await expect(
      executeExtensionBtcSend({
        signer,
        recipient: 'not-a-btc-address',
        amountText: '0.001',
        feeTier: 'medium',
      })
    ).rejects.toThrow();

    await expect(
      executeExtensionBtcSend({
        signer,
        recipient,
        amountText: '0',
        feeTier: 'medium',
      })
    ).rejects.toThrow('positive BTC amount');
  });

  it('builds, signs, and broadcasts a Stacks STX send end-to-end', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const sender = await signer.getAccount('stx', 0);
    const recipient = (await signer.getAccount('stx', 1)).address;
    const expectedTxid = `0x${'b'.repeat(64)}`;
    let broadcastBody: unknown = null;

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith(`/extended/v1/address/${encodeURIComponent(sender.address)}/nonces`)) {
        return new Response(JSON.stringify({ possible_next_nonce: 7 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/v2/fees/transfer')) {
        return new Response('250', { status: 200 });
      }
      if (url.endsWith('/v2/transactions') && init?.method === 'POST') {
        broadcastBody = init.body;
        return new Response(JSON.stringify(expectedTxid), { status: 200 });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    const result = await executeExtensionStxSend({
      signer,
      recipient,
      amountText: '2.5',
      memo: 'stackr test',
    });

    expect(result).toEqual({
      txid: expectedTxid,
      feeMicroStx: '45000',
    });
    expect(broadcastBody).toBeInstanceOf(Uint8Array);
    expect((broadcastBody as Uint8Array).byteLength).toBeGreaterThan(80);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    await expect(
      executeExtensionStxSend({
        signer,
        recipient: '0x1111111111111111111111111111111111111111',
        amountText: '1',
      })
    ).rejects.toThrow();

    await expect(
      executeExtensionStxSend({
        signer,
        recipient,
        amountText: '1',
        memo: 'x'.repeat(35),
      })
    ).rejects.toThrow('34 bytes');
  });
});
