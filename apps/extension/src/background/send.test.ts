import {
  BtcAssetVerificationError,
  formatOutpoint,
  type BtcUtxoAssetIndexer,
} from '@stackr/services';
import { createSigner, type SecureStorage } from '@stackr/signer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  executeExtensionBtcSend,
  executeExtensionEthSend,
  executeExtensionProtectedCoinTransfer,
  executeExtensionSolSend,
  executeExtensionStxSend,
  executeExtensionSuiSend,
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

  it('builds, signs, and broadcasts an EIP-1559 ETH send end-to-end', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const recipient = (await signer.getAccount('eth', 1)).address;
    const expectedTxid = `0x${'e'.repeat(64)}`;
    let rawSignedTx = '';

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.method === 'eth_getTransactionCount') {
        return Response.json({ jsonrpc: '2.0', id: 1, result: '0x2' });
      }
      if (body.method === 'eth_getBlockByNumber') {
        return Response.json({ jsonrpc: '2.0', id: 1, result: { baseFeePerGas: '0x3b9aca00' } });
      }
      if (body.method === 'eth_maxPriorityFeePerGas') {
        return Response.json({ jsonrpc: '2.0', id: 1, result: '0x3b9aca00' });
      }
      if (body.method === 'eth_sendRawTransaction') {
        rawSignedTx = String(body.params[0]);
        return Response.json({ jsonrpc: '2.0', id: 1, result: expectedTxid });
      }
      throw new Error(`Unexpected ETH RPC method: ${String(body.method)}`);
    });

    const result = await executeExtensionEthSend({
      signer,
      recipient,
      amountText: '0.25',
    });

    expect(result.txid).toBe(expectedTxid);
    expect(BigInt(result.estimatedFeeWei)).toBe(21_000n * 2_000_000_000n);
    expect(BigInt(result.maxFeeWei)).toBe(21_000n * 3_000_000_000n);
    expect(rawSignedTx.startsWith('0x02')).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(4);

    await expect(
      executeExtensionEthSend({ signer, recipient: 'not-eth', amountText: '0.1' })
    ).rejects.toThrow();

    await expect(executeExtensionEthSend({ signer, recipient, amountText: '0' })).rejects.toThrow(
      'positive ETH amount'
    );
  });

  it('builds, signs, and broadcasts a SOL SystemProgram transfer end-to-end', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const recipient = (await signer.getAccount('sol', 1)).address;
    const expectedTxid =
      '5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW';
    const blockhash = '4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi';
    let sentTxBase64 = '';

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.method === 'getLatestBlockhash') {
        return Response.json({
          jsonrpc: '2.0',
          id: 1,
          result: { value: { blockhash, lastValidBlockHeight: 999 } },
        });
      }
      if (body.method === 'sendTransaction') {
        sentTxBase64 = String(body.params[0]);
        return Response.json({ jsonrpc: '2.0', id: 1, result: expectedTxid });
      }
      throw new Error(`Unexpected SOL RPC method: ${String(body.method)}`);
    });

    const result = await executeExtensionSolSend({
      signer,
      recipient,
      amountText: '1.5',
    });

    expect(result).toEqual({
      txid: expectedTxid,
      feeLamports: '5000',
    });
    expect(sentTxBase64.length).toBeGreaterThan(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await expect(
      executeExtensionSolSend({ signer, recipient: '0x1234', amountText: '1' })
    ).rejects.toThrow();

    await expect(executeExtensionSolSend({ signer, recipient, amountText: '0' })).rejects.toThrow(
      'positive SOL amount'
    );
  });

  it('builds, signs, and broadcasts a SUI transfer end-to-end', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const recipient = (await signer.getAccount('sui', 1)).address;
    const expectedTxid = '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin';
    const coinId = `0x${'1'.repeat(64)}`;
    let sentSignature = '';

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.method === 'suix_getReferenceGasPrice') {
        return Response.json({ jsonrpc: '2.0', id: 1, result: '750' });
      }
      if (body.method === 'suix_getCoins') {
        return Response.json({
          jsonrpc: '2.0',
          id: 1,
          result: {
            data: [{ coinObjectId: coinId, version: '1', digest: 'd1', balance: '5000000000' }],
          },
        });
      }
      if (body.method === 'unsafe_paySui') {
        return Response.json({ jsonrpc: '2.0', id: 1, result: { txBytes: 'AQIDBA==' } });
      }
      if (body.method === 'sui_executeTransactionBlock') {
        sentSignature = String(body.params[1][0]);
        return Response.json({
          jsonrpc: '2.0',
          id: 1,
          result: { digest: expectedTxid, effects: { status: { status: 'success' } } },
        });
      }
      throw new Error(`Unexpected SUI RPC method: ${String(body.method)}`);
    });

    const result = await executeExtensionSuiSend({
      signer,
      recipient,
      amountText: '2',
    });

    expect(result).toEqual({
      txid: expectedTxid,
      estimatedFeeMist: '2000000',
    });
    expect(sentSignature.length).toBeGreaterThan(100);
    expect(fetchMock).toHaveBeenCalledTimes(4);

    await expect(
      executeExtensionSuiSend({ signer, recipient: '0x1234', amountText: '1' })
    ).rejects.toThrow();

    await expect(executeExtensionSuiSend({ signer, recipient, amountText: '0' })).rejects.toThrow(
      'positive SUI amount'
    );
  });
});
