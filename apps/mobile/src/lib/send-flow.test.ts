import {
  BtcAssetVerificationError,
  formatOutpoint,
  unconfiguredUtxoAssetIndexer,
  type BtcUtxoAssetIndexer,
} from '@stackr/services';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createSigner } from './contracts/signer';
import {
  BroadcastUncertainError,
  executeBtcSend,
  executeEthSend,
  executeProtectedCoinTransfer,
  executeSolSend,
  executeStxSend,
  executeSuiSend,
  formatBaseUnitsShort,
  parseDecimalToBaseUnits,
  validateSendInput,
} from './send-flow';

describe('send-flow helpers', () => {
  it('parses decimal amounts to exact BigInt satoshis and microSTX without float drift', () => {
    expect(parseDecimalToBaseUnits('0.1', 8)).toBe(10_000_000n);
    expect(parseDecimalToBaseUnits('0.00000001', 8)).toBe(1n);
    expect(parseDecimalToBaseUnits('12.345678', 6)).toBe(12_345_678n);
    expect(parseDecimalToBaseUnits('0', 8)).toBeNull();
    expect(parseDecimalToBaseUnits('-1', 8)).toBeNull();
    expect(parseDecimalToBaseUnits('0.1234567', 6)).toBeNull();
  });

  it('formats base units back to compact decimal strings', () => {
    expect(formatBaseUnitsShort(10_000_000n, 8)).toBe('0.1');
    expect(formatBaseUnitsShort(180n, 6)).toBe('0.00018');
    expect(formatBaseUnitsShort(1_000_000n, 6)).toBe('1');
  });

  it('validates BTC and STX recipients and amounts cleanly', () => {
    expect(
      validateSendInput({
        chain: 'btc',
        recipient: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
        amountText: '0.001',
      })
    ).toEqual({
      ok: true,
      recipient: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
      baseUnits: 100_000n,
    });

    expect(
      validateSendInput({
        chain: 'stx',
        recipient: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7',
        amountText: '2.5',
      })
    ).toEqual({
      ok: true,
      recipient: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7',
      baseUnits: 2_500_000n,
    });

    expect(validateSendInput({ chain: 'btc', recipient: 'not-btc', amountText: '0.1' }).ok).toBe(
      false
    );
    expect(
      validateSendInput({
        chain: 'stx',
        recipient: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7',
        amountText: '0',
      }).ok
    ).toBe(false);
  });
});

describe('broadcast uncertainty protection', () => {
  const TEST_MNEMONIC =
    'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

  async function makeInitializedSigner() {
    const map = new Map<string, string>();
    const signer = createSigner({
      get: async (k) => map.get(k) ?? null,
      set: async (k, v) => {
        map.set(k, v);
      },
      delete: async (k) => {
        map.delete(k);
      },
    });
    await signer.initialize(TEST_MNEMONIC);
    return signer;
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const verifiedCleanIndexer: BtcUtxoAssetIndexer = {
    provider: 'ord',
    fetchAddressUtxoAssets: async () => ({
      status: 'verified',
      provider: 'ord',
      coversUnconfirmed: false,
      byOutpoint: new Map([[formatOutpoint('a'.repeat(64), 0), []]]),
    }),
  };

  it('throws BroadcastUncertainError when BTC broadcast fails after signing', async () => {
    const signer = await makeInitializedSigner();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/utxo')) {
        return Response.json([
          {
            txid: 'a'.repeat(64),
            vout: 0,
            value: 200_000,
            status: { confirmed: true },
          },
        ]);
      }
      if (url.endsWith('/fee-estimates')) {
        return Response.json({ '6': 5 });
      }
      if (url.endsWith('/tx')) {
        throw new Error('connection reset while waiting for response');
      }
      throw new Error(`unexpected url ${url}`);
    });

    await expect(
      executeBtcSend({
        signer,
        recipient: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
        amountSats: 50_000n,
        feeTier: 'medium',
        indexer: verifiedCleanIndexer,
      })
    ).rejects.toBeInstanceOf(BroadcastUncertainError);
  });

  it('stops BTC sends before signing when no asset indexer is configured', async () => {
    const signer = await makeInitializedSigner();
    const signSpy = vi.spyOn(signer, 'signTransaction');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/utxo')) {
        return Response.json([
          { txid: 'a'.repeat(64), vout: 0, value: 200_000, status: { confirmed: true } },
        ]);
      }
      if (url.endsWith('/fee-estimates')) {
        return Response.json({ '6': 5 });
      }
      throw new Error(`unexpected url ${url}`);
    });

    await expect(
      executeBtcSend({
        signer,
        recipient: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
        amountSats: 50_000n,
        feeTier: 'medium',
        indexer: unconfiguredUtxoAssetIndexer,
      })
    ).rejects.toBeInstanceOf(BtcAssetVerificationError);
    expect(signSpy).not.toHaveBeenCalled();
  });

  it('moves one protected coin intact with a separate cardinal coin paying the fee', async () => {
    const signer = await makeInitializedSigner();
    const protectedTxid = 'a'.repeat(64);
    const feeTxid = 'b'.repeat(64);
    const broadcastTxid = 'c'.repeat(64);

    const indexer: BtcUtxoAssetIndexer = {
      provider: 'ord',
      fetchAddressUtxoAssets: async () => ({
        status: 'verified',
        provider: 'ord',
        coversUnconfirmed: false,
        byOutpoint: new Map([
          [
            formatOutpoint(protectedTxid, 0),
            [{ kind: 'inscription', id: 'ins-7', label: 'Ins #7' }],
          ],
          [formatOutpoint(feeTxid, 0), []],
        ]),
      }),
    };

    let broadcastTxHex = '';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/utxo')) {
        return Response.json([
          { txid: protectedTxid, vout: 0, value: 546, status: { confirmed: true } },
          { txid: feeTxid, vout: 0, value: 80_000, status: { confirmed: true } },
        ]);
      }
      if (url.endsWith('/fee-estimates')) {
        return Response.json({ '6': 5 });
      }
      if (url.endsWith('/tx')) {
        broadcastTxHex = String(init?.body ?? '');
        return new Response(broadcastTxid, { status: 200 });
      }
      throw new Error(`unexpected url ${url}`);
    });

    const res = await executeProtectedCoinTransfer({
      signer,
      protectedCoin: { txid: protectedTxid, vout: 0, valueSats: 546n, confirmed: true },
      recipient: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
      feeTier: 'medium',
      indexer,
    });
    expect(res.txid).toBe(broadcastTxid);
    // Input 0 must be the protected coin (all-0xaa prevout) before the fee coin (all-0xbb prevout).
    const protectedIdx = broadcastTxHex.toLowerCase().indexOf(protectedTxid);
    const feeIdx = broadcastTxHex.toLowerCase().indexOf(feeTxid);
    expect(protectedIdx).toBeGreaterThan(-1);
    expect(feeIdx).toBeGreaterThan(protectedIdx);

    // Rejects stale protected coin that is no longer present in fresh UTXOs before signing.
    const signSpy = vi.spyOn(signer, 'signTransaction');
    await expect(
      executeProtectedCoinTransfer({
        signer,
        protectedCoin: { txid: 'd'.repeat(64), vout: 0, valueSats: 546n, confirmed: true },
        recipient: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
        feeTier: 'medium',
        indexer,
      })
    ).rejects.toThrow(/no longer unspent/i);
    expect(signSpy).not.toHaveBeenCalled();
  });

  it('throws BroadcastUncertainError when STX broadcast fails after signing', async () => {
    const signer = await makeInitializedSigner();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/nonces')) {
        return Response.json({ possible_next_nonce: 0 });
      }
      if (url.endsWith('/v2/fees/transfer')) {
        return new Response('2', { status: 200 });
      }
      if (url.endsWith('/v2/transactions')) {
        return new Response('gateway timeout', { status: 504 });
      }
      throw new Error(`unexpected url ${url}`);
    });

    await expect(
      executeStxSend({
        signer,
        recipient: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7',
        amountMicroStx: 1_000_000n,
      })
    ).rejects.toBeInstanceOf(BroadcastUncertainError);
  });

  it('does not flag pre-broadcast UTXO errors as BroadcastUncertainError', async () => {
    const signer = await makeInitializedSigner();
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));

    let caught: unknown;
    try {
      await executeBtcSend({
        signer,
        recipient: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
        amountSats: 50_000n,
        feeTier: 'medium',
        indexer: verifiedCleanIndexer,
      });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(Error);
    expect(caught).not.toBeInstanceOf(BroadcastUncertainError);
  });

  it('executes ETH, SOL, and SUI sends end-to-end and wraps post-sign broadcast errors as BroadcastUncertainError', async () => {
    const signer = await makeInitializedSigner();

    // ETH happy path + broadcast uncertainty
    const ethTxHash = `0x${'e'.repeat(64)}`;
    let ethRawHex = '';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.method === 'eth_getTransactionCount') {
        return Response.json({ jsonrpc: '2.0', id: 1, result: '0x3' });
      }
      if (body.method === 'eth_getBlockByNumber') {
        return Response.json({ jsonrpc: '2.0', id: 1, result: { baseFeePerGas: '0x3b9aca00' } });
      }
      if (body.method === 'eth_maxPriorityFeePerGas') {
        return Response.json({ jsonrpc: '2.0', id: 1, result: '0x3b9aca00' });
      }
      if (body.method === 'eth_sendRawTransaction') {
        ethRawHex = String(body.params[0]);
        return Response.json({ jsonrpc: '2.0', id: 1, result: ethTxHash });
      }
      throw new Error(`unexpected ETH RPC method ${String(body.method)}`);
    });

    const ethOutcome = await executeEthSend({
      signer,
      recipient: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
      amountWei: 100_000_000_000_000_000n,
    });
    expect(ethOutcome.chain).toBe('eth');
    expect(ethOutcome.txid).toBe(ethTxHash);
    expect(ethOutcome.feeDisplay).toContain('ETH');
    expect(ethRawHex.startsWith('0x02')).toBe(true);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.method === 'eth_getTransactionCount') {
        return Response.json({ jsonrpc: '2.0', id: 1, result: '0x3' });
      }
      if (body.method === 'eth_getBlockByNumber') {
        return Response.json({ jsonrpc: '2.0', id: 1, result: { baseFeePerGas: '0x3b9aca00' } });
      }
      if (body.method === 'eth_maxPriorityFeePerGas') {
        return Response.json({ jsonrpc: '2.0', id: 1, result: '0x3b9aca00' });
      }
      if (body.method === 'eth_sendRawTransaction') {
        throw new Error('socket closed');
      }
      throw new Error(`unexpected ETH RPC method ${String(body.method)}`);
    });

    await expect(
      executeEthSend({
        signer,
        recipient: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
        amountWei: 100_000_000_000_000_000n,
      })
    ).rejects.toBeInstanceOf(BroadcastUncertainError);

    // SOL happy path + broadcast uncertainty
    const solRecipient = (await signer.getAccount('sol', 1)).address;
    const solSig =
      '5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW';
    const solBlockhash = '4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi';
    let solWireBase64 = '';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.method === 'getLatestBlockhash') {
        return Response.json({
          jsonrpc: '2.0',
          id: 1,
          result: { value: { blockhash: solBlockhash, lastValidBlockHeight: 100 } },
        });
      }
      if (body.method === 'sendTransaction') {
        solWireBase64 = String(body.params[0]);
        return Response.json({ jsonrpc: '2.0', id: 1, result: solSig });
      }
      throw new Error(`unexpected SOL RPC method ${String(body.method)}`);
    });

    const solOutcome = await executeSolSend({
      signer,
      recipient: solRecipient,
      amountLamports: 250_000_000n,
    });
    expect(solOutcome).toEqual({
      chain: 'sol',
      txid: solSig,
      feeDisplay: '0.000005 SOL',
    });
    expect(solWireBase64.length).toBeGreaterThan(200);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.method === 'getLatestBlockhash') {
        return Response.json({
          jsonrpc: '2.0',
          id: 1,
          result: { value: { blockhash: solBlockhash, lastValidBlockHeight: 100 } },
        });
      }
      if (body.method === 'sendTransaction') {
        return new Response('timeout', { status: 504 });
      }
      throw new Error(`unexpected SOL RPC method ${String(body.method)}`);
    });

    await expect(
      executeSolSend({
        signer,
        recipient: solRecipient,
        amountLamports: 250_000_000n,
      })
    ).rejects.toBeInstanceOf(BroadcastUncertainError);

    // SUI happy path + broadcast uncertainty
    const suiRecipient = (await signer.getAccount('sui', 1)).address;
    const suiDigest = '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin';
    const suiCoinId = `0x${'1'.repeat(64)}`;
    let suiSigParam = '';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.method === 'suix_getReferenceGasPrice') {
        return Response.json({ jsonrpc: '2.0', id: 1, result: '750' });
      }
      if (body.method === 'suix_getCoins') {
        return Response.json({
          jsonrpc: '2.0',
          id: 1,
          result: {
            data: [{ coinObjectId: suiCoinId, version: '1', digest: 'd1', balance: '5000000000' }],
          },
        });
      }
      if (body.method === 'unsafe_paySui') {
        return Response.json({ jsonrpc: '2.0', id: 1, result: { txBytes: 'AQIDBA==' } });
      }
      if (body.method === 'sui_executeTransactionBlock') {
        suiSigParam = String(body.params[1][0]);
        return Response.json({
          jsonrpc: '2.0',
          id: 1,
          result: { digest: suiDigest, effects: { status: { status: 'success' } } },
        });
      }
      throw new Error(`unexpected SUI RPC method ${String(body.method)}`);
    });

    const suiOutcome = await executeSuiSend({
      signer,
      recipient: suiRecipient,
      amountMist: 1_000_000_000n,
    });
    expect(suiOutcome).toEqual({
      chain: 'sui',
      txid: suiDigest,
      feeDisplay: '~0.002 SUI',
    });
    expect(suiSigParam.length).toBeGreaterThan(100);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.method === 'suix_getReferenceGasPrice') {
        return Response.json({ jsonrpc: '2.0', id: 1, result: '750' });
      }
      if (body.method === 'suix_getCoins') {
        return Response.json({
          jsonrpc: '2.0',
          id: 1,
          result: {
            data: [{ coinObjectId: suiCoinId, version: '1', digest: 'd1', balance: '5000000000' }],
          },
        });
      }
      if (body.method === 'unsafe_paySui') {
        return Response.json({ jsonrpc: '2.0', id: 1, result: { txBytes: 'AQIDBA==' } });
      }
      if (body.method === 'sui_executeTransactionBlock') {
        throw new Error('upstream reset');
      }
      throw new Error(`unexpected SUI RPC method ${String(body.method)}`);
    });

    await expect(
      executeSuiSend({
        signer,
        recipient: suiRecipient,
        amountMist: 1_000_000_000n,
      })
    ).rejects.toBeInstanceOf(BroadcastUncertainError);
  });
});
