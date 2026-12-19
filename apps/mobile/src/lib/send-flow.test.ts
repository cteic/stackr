import {
  BTC_HEURISTIC_PROTECTION_NOTICE,
  formatOutpoint,
  SUI_GRAPHQL_URL,
  unconfiguredUtxoAssetIndexer,
  type BtcUtxoAssetIndexer,
  type UtxoIndexResult,
} from '@stackr/services';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createSigner } from './contracts/signer';
import {
  describeSendQuote,
  executeProtectedCoinMove,
  executeSend,
  formatBaseUnitsShort,
  inspectBtcCoins,
  parseDecimalToBaseUnits,
  plainRejectionReason,
  preQuoteError,
  quoteProtectedCoinMove,
  quoteSend,
  rebroadcast,
  REBROADCAST_REFUSED_MESSAGE,
  stxMemoError,
  validateSendInput,
  type SendQuote,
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

const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const BTC_RECIPIENT = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const TAPROOT_RECIPIENT = 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr';
const STX_RECIPIENT = 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7';
const ETH_RECIPIENT = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const CLEAN_TXID = 'a'.repeat(64);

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

function urlOf(input: string | URL | Request): string {
  return typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
}

function rpcMethod(init: RequestInit | undefined): string {
  const body: unknown = JSON.parse(String(init?.body ?? '{}'));
  if (typeof body === 'object' && body !== null && 'method' in body) return String(body.method);
  return '';
}

function indexer(result: UtxoIndexResult): BtcUtxoAssetIndexer {
  return { provider: 'ord', fetchAddressUtxoAssets: async () => result };
}

const verifiedClean = indexer({
  status: 'verified',
  provider: 'ord',
  coversUnconfirmed: false,
  byOutpoint: new Map([[formatOutpoint(CLEAN_TXID, 0), []]]),
});

/** Esplora stubs: one 200,000 sat confirmed coin, 5 sat/vB, and a broadcast reply. */
function stubBtc(broadcast: () => Response | Promise<Response>) {
  const calls: string[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = urlOf(input);
    calls.push(url);
    if (url.endsWith('/utxo')) {
      return Response.json([
        { txid: CLEAN_TXID, vout: 0, value: 200_000, status: { confirmed: true } },
      ]);
    }
    if (url.endsWith('/fee-estimates')) return Response.json({ '1': 9, '3': 7, '6': 5, '144': 1 });
    if (url.endsWith('/tx')) return broadcast();
    throw new Error(`unexpected url ${url}`);
  });
  return calls;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('form checks before any network call', () => {
  it('refuses BTC amounts under the dust limit for the recipient type', () => {
    expect(
      preQuoteError({ chain: 'btc', recipient: BTC_RECIPIENT, baseUnits: 545n, memo: '' })
    ).toMatch(/at least 546 sats/);
    expect(
      preQuoteError({ chain: 'btc', recipient: TAPROOT_RECIPIENT, baseUnits: 330n, memo: '' })
    ).toBeNull();
  });

  it('measures the Stacks memo in UTF-8 bytes, not characters', () => {
    expect(stxMemoError('a'.repeat(34))).toBeNull();
    // 12 characters, 36 bytes.
    expect(stxMemoError('€'.repeat(12))).toMatch(/36 bytes. The limit is 34 bytes/);
  });

  it('maps a Solana rent refusal to plain copy', () => {
    expect(
      plainRejectionReason(
        'sol',
        'SOL RPC sendTransaction error: Transaction results in an account (1) with insufficient funds for rent'
      )
    ).toMatch(/below the 0.00089088 SOL minimum/);
  });
});

describe('BTC quote, review and send', () => {
  it('shows fee, fee rate, coins, change and total before anything is signed', async () => {
    const signer = await makeInitializedSigner();
    const signSpy = vi.spyOn(signer, 'signTransaction');
    stubBtc(() => new Response('unused'));

    const quote = await quoteSend({
      signer,
      chain: 'btc',
      recipient: BTC_RECIPIENT,
      baseUnits: 50_000n,
      feeTier: 'medium',
      indexer: verifiedClean,
    });

    expect(signSpy).not.toHaveBeenCalled();
    const rows = describeSendQuote(quote);
    expect(rows.map((row) => row.label)).toEqual([
      'Amount',
      'To',
      'Network fee',
      'Fee rate',
      'Coins spent',
      'Change back to you',
      'Total from wallet',
    ]);
    expect(rows.find((row) => row.label === 'Fee rate')?.value).toBe('5 sat/vB');
    expect(rows.find((row) => row.label === 'Coins spent')?.value).toBe('1');
  });

  it('signs the quoted send and reports an accepted broadcast', async () => {
    const signer = await makeInitializedSigner();
    const txid = 'c'.repeat(64);
    stubBtc(() => new Response(txid));
    const quote = await quoteSend({
      signer,
      chain: 'btc',
      recipient: BTC_RECIPIENT,
      baseUnits: 50_000n,
      feeTier: 'medium',
      indexer: verifiedClean,
    });

    const result = await executeSend({ signer, quote, indexer: verifiedClean });
    expect(result).toMatchObject({ status: 'accepted', chain: 'btc', txid });
  });

  it('returns an uncertain result carrying the signed bytes, and re-broadcasts the same bytes', async () => {
    const signer = await makeInitializedSigner();
    const bodies: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = urlOf(input);
      if (url.endsWith('/utxo')) {
        return Response.json([
          { txid: CLEAN_TXID, vout: 0, value: 200_000, status: { confirmed: true } },
        ]);
      }
      if (url.endsWith('/fee-estimates')) return Response.json({ '3': 7, '6': 5 });
      if (url.endsWith('/tx')) {
        bodies.push(String(init?.body ?? ''));
        return new Response('gateway timeout', { status: 504 });
      }
      throw new Error(`unexpected url ${url}`);
    });
    const quote = await quoteSend({
      signer,
      chain: 'btc',
      recipient: BTC_RECIPIENT,
      baseUnits: 50_000n,
      feeTier: 'medium',
      indexer: verifiedClean,
    });
    const signSpy = vi.spyOn(signer, 'signTransaction');

    const result = await executeSend({ signer, quote, indexer: verifiedClean });
    expect(result.status).toBe('uncertain');
    if (result.status !== 'uncertain') return;
    expect(result.pending).toEqual({ chain: 'btc', signed: bodies[0] });

    const again = await rebroadcast(result.pending, result.feeDisplay);
    expect(again.status).toBe('uncertain');
    expect(bodies[1]).toBe(bodies[0]);
    expect(signSpy).toHaveBeenCalledTimes(1);
  });

  it('keeps a refused re-broadcast uncertain, because the first attempt may have landed', async () => {
    const signer = await makeInitializedSigner();
    let posts = 0;
    stubBtc(() => {
      posts += 1;
      if (posts === 1) return new Response('gateway timeout', { status: 504 });
      return new Response('sendrawtransaction RPC error: bad-txns-inputs-missingorspent', {
        status: 400,
      });
    });
    const quote = await quoteSend({
      signer,
      chain: 'btc',
      recipient: BTC_RECIPIENT,
      baseUnits: 50_000n,
      feeTier: 'medium',
      indexer: verifiedClean,
    });
    const first = await executeSend({ signer, quote, indexer: verifiedClean });
    if (first.status !== 'uncertain') throw new Error('expected uncertain');

    const again = await rebroadcast(first.pending, first.feeDisplay);
    expect(again.status).toBe('uncertain');
    if (again.status !== 'uncertain') return;
    expect(again.reason).toContain(REBROADCAST_REFUSED_MESSAGE);
    expect(again.pending).toEqual(first.pending);
  });

  it('reports a refused re-broadcast as accepted when the transaction is already on chain', async () => {
    const signer = await makeInitializedSigner();
    let posts = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = urlOf(input);
      if (url.endsWith('/utxo')) {
        return Response.json([
          { txid: CLEAN_TXID, vout: 0, value: 200_000, status: { confirmed: true } },
        ]);
      }
      if (url.endsWith('/fee-estimates')) return Response.json({ '3': 7, '6': 5 });
      if (url.endsWith('/status')) return Response.json({ confirmed: false });
      if (url.endsWith('/tx')) {
        posts += 1;
        if (posts === 1) return new Response('gateway timeout', { status: 504 });
        return new Response('bad-txns-inputs-missingorspent', { status: 400 });
      }
      throw new Error(`unexpected url ${url}`);
    });
    const quote = await quoteSend({
      signer,
      chain: 'btc',
      recipient: BTC_RECIPIENT,
      baseUnits: 50_000n,
      feeTier: 'medium',
      indexer: verifiedClean,
    });
    const first = await executeSend({ signer, quote, indexer: verifiedClean });
    if (first.status !== 'uncertain') throw new Error('expected uncertain');

    const again = await rebroadcast(first.pending, first.feeDisplay);
    expect(again.status).toBe('accepted');
  });

  it('reports a node refusal as rejected, not uncertain', async () => {
    const signer = await makeInitializedSigner();
    stubBtc(() => new Response('sendrawtransaction RPC error: dust', { status: 400 }));
    const quote = await quoteSend({
      signer,
      chain: 'btc',
      recipient: BTC_RECIPIENT,
      baseUnits: 50_000n,
      feeTier: 'medium',
      indexer: verifiedClean,
    });
    const result = await executeSend({ signer, quote, indexer: verifiedClean });
    expect(result).toMatchObject({ status: 'rejected', chain: 'btc' });
  });

  it('uses the size rule with a notice when no indexer is set up, and needs the acknowledgement', async () => {
    const signer = await makeInitializedSigner();
    stubBtc(() => new Response('d'.repeat(64)));
    const quote = await quoteSend({
      signer,
      chain: 'btc',
      recipient: BTC_RECIPIENT,
      baseUnits: 50_000n,
      feeTier: 'medium',
      indexer: unconfiguredUtxoAssetIndexer,
    });
    expect(quote.chain === 'btc' ? quote.quote.protectionNotice : null).toBe(
      BTC_HEURISTIC_PROTECTION_NOTICE
    );

    const signSpy = vi.spyOn(signer, 'signTransaction');
    await expect(
      executeSend({ signer, quote, indexer: unconfiguredUtxoAssetIndexer })
    ).rejects.toThrow(/Acknowledge/);
    expect(signSpy).not.toHaveBeenCalled();

    const result = await executeSend({
      signer,
      quote,
      indexer: unconfiguredUtxoAssetIndexer,
      heuristicAcknowledged: true,
    });
    expect(result.status).toBe('accepted');
  });

  it('keeps sends blocked when a configured indexer fails', async () => {
    const signer = await makeInitializedSigner();
    stubBtc(() => new Response('unused'));
    const failing = indexer({ status: 'failed', reason: 'indexer timed out' });

    await expect(
      quoteSend({
        signer,
        chain: 'btc',
        recipient: BTC_RECIPIENT,
        baseUnits: 50_000n,
        feeTier: 'medium',
        indexer: failing,
      })
    ).rejects.toThrow(/indexer timed out/);

    const address = (await signer.getAccount('btc', 0)).address;
    const coins = await inspectBtcCoins({ address, indexer: failing });
    expect(coins.protectionMode).toBe('unavailable');
  });

  it('flags a send that spends a coin holding an unprotected asset and needs an acknowledgement', async () => {
    const signer = await makeInitializedSigner();
    stubBtc(() => new Response('e'.repeat(64)));
    const withInscription = indexer({
      status: 'verified',
      provider: 'ord',
      coversUnconfirmed: false,
      byOutpoint: new Map([
        [formatOutpoint(CLEAN_TXID, 0), [{ kind: 'inscription', id: 'ins-1', label: 'Ins #1' }]],
      ]),
    });
    const unprotectedAssetIds = new Set(['ins-1']);
    const quote = await quoteSend({
      signer,
      chain: 'btc',
      recipient: BTC_RECIPIENT,
      baseUnits: 50_000n,
      feeTier: 'medium',
      indexer: withInscription,
      unprotectedAssetIds,
    });
    expect(quote.chain === 'btc' ? quote.unprotectedSpends : []).toEqual([
      { outpoint: formatOutpoint(CLEAN_TXID, 0), assets: [{ id: 'ins-1', label: 'Ins #1' }] },
    ]);

    await expect(
      executeSend({ signer, quote, indexer: withInscription, unprotectedAssetIds })
    ).rejects.toThrow(/unprotected assets/);
  });
});

describe('STX quote and send', () => {
  it('signs with the quoted fee and refuses a fee the user did not see', async () => {
    const signer = await makeInitializedSigner();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = urlOf(input);
      if (url.endsWith('/v2/fees/transfer')) return new Response('2');
      if (url.endsWith('/nonces')) return Response.json({ possible_next_nonce: 0 });
      if (url.endsWith('/v2/transactions')) return new Response(`"${'f'.repeat(64)}"`);
      throw new Error(`unexpected url ${url}`);
    });
    const quote = await quoteSend({
      signer,
      chain: 'stx',
      recipient: STX_RECIPIENT,
      baseUnits: 1_000_000n,
      feeTier: 'medium',
      memo: 'rent',
    });
    expect(describeSendQuote(quote).find((row) => row.label === 'Network fee')?.value).toBe(
      '0.00036 STX'
    );
    expect(describeSendQuote(quote).find((row) => row.label === 'Memo')?.value).toBe('rent');

    const result = await executeSend({ signer, quote });
    expect(result).toMatchObject({ status: 'accepted', txid: 'f'.repeat(64) });

    const tampered: SendQuote =
      quote.chain === 'stx'
        ? { ...quote, quote: { ...quote.quote, feeMicroStx: 2_000_000n } }
        : quote;
    await expect(executeSend({ signer, quote: tampered })).rejects.toThrow(/fee/i);
  });

  it('returns uncertain on a 504 so the same bytes can be sent again', async () => {
    const signer = await makeInitializedSigner();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = urlOf(input);
      if (url.endsWith('/v2/fees/transfer')) return new Response('2');
      if (url.endsWith('/nonces')) return Response.json({ possible_next_nonce: 0 });
      if (url.endsWith('/v2/transactions')) return new Response('timeout', { status: 504 });
      throw new Error(`unexpected url ${url}`);
    });
    const quote = await quoteSend({
      signer,
      chain: 'stx',
      recipient: STX_RECIPIENT,
      baseUnits: 1_000_000n,
      feeTier: 'medium',
    });
    const result = await executeSend({ signer, quote });
    expect(result.status).toBe('uncertain');
  });
});

describe('ETH quote and send', () => {
  function stubEth(onSend: () => Response, baseFeeHex = '0x3b9aca00') {
    let raw = '';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      const method = rpcMethod(init);
      const reply = (result: unknown) => Response.json({ jsonrpc: '2.0', id: 1, result });
      if (method === 'eth_chainId') return reply('0x1');
      if (method === 'eth_getCode') return reply('0x');
      if (method === 'eth_getTransactionCount') return reply('0x3');
      if (method === 'eth_getBlockByNumber') return reply({ baseFeePerGas: baseFeeHex });
      if (method === 'eth_maxPriorityFeePerGas') return reply('0x3b9aca00');
      if (method === 'eth_sendRawTransaction') {
        const body: unknown = JSON.parse(String(init?.body ?? '{}'));
        if (
          typeof body === 'object' &&
          body !== null &&
          'params' in body &&
          Array.isArray(body.params)
        ) {
          raw = String(body.params[0]);
        }
        return onSend();
      }
      throw new Error(`unexpected ETH RPC method ${method}`);
    });
    return () => raw;
  }

  it('shows a numeric fee and total, then signs with the quoted fee', async () => {
    const signer = await makeInitializedSigner();
    const hash = `0x${'e'.repeat(64)}`;
    const rawOf = stubEth(() => Response.json({ jsonrpc: '2.0', id: 1, result: hash }));
    const quote = await quoteSend({
      signer,
      chain: 'eth',
      recipient: ETH_RECIPIENT,
      baseUnits: 100_000_000_000_000_000n,
      feeTier: 'medium',
    });
    const rows = describeSendQuote(quote);
    expect(rows.find((row) => row.label === 'Likely fee')?.value).toBe('0.000042 ETH');
    expect(rows.find((row) => row.label === 'Most from wallet')?.value).toBe('0.100063 ETH');

    const result = await executeSend({ signer, quote });
    expect(result).toMatchObject({ status: 'accepted', txid: hash });
    expect(rawOf().startsWith('0x02')).toBe(true);
  });

  it('stops before signing when the fee rose past the quote', async () => {
    const signer = await makeInitializedSigner();
    stubEth(() => Response.json({ jsonrpc: '2.0', id: 1, result: `0x${'e'.repeat(64)}` }));
    const quote = await quoteSend({
      signer,
      chain: 'eth',
      recipient: ETH_RECIPIENT,
      baseUnits: 100_000_000_000_000_000n,
      feeTier: 'medium',
    });
    stubEth(() => Response.json({}), '0x2540be400');
    const signSpy = vi.spyOn(signer, 'signTransaction');
    await expect(executeSend({ signer, quote })).rejects.toThrow(/fee rose/);
    expect(signSpy).not.toHaveBeenCalled();
  });
});

describe('SOL quote and send', () => {
  const blockhash = '4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi';
  const signature =
    '5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW';

  function stubSol(params: {
    sender: string;
    senderLamports: number;
    recipientLamports: number;
    onSend: () => Response;
  }) {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      const body: unknown = JSON.parse(String(init?.body ?? '{}'));
      const method = rpcMethod(init);
      const reply = (result: unknown) => Response.json({ jsonrpc: '2.0', id: 1, result });
      if (method === 'getBalance') {
        const owner =
          typeof body === 'object' &&
          body !== null &&
          'params' in body &&
          Array.isArray(body.params)
            ? String(body.params[0])
            : '';
        return reply({
          value: owner === params.sender ? params.senderLamports : params.recipientLamports,
        });
      }
      if (method === 'getLatestBlockhash') {
        return reply({ value: { blockhash, lastValidBlockHeight: 100 } });
      }
      if (method === 'sendTransaction') return params.onSend();
      throw new Error(`unexpected SOL RPC method ${method}`);
    });
  }

  it('checks balance and rent before quoting, then sends', async () => {
    const signer = await makeInitializedSigner();
    const sender = (await signer.getAccount('sol', 0)).address;
    const recipient = (await signer.getAccount('sol', 1)).address;

    stubSol({
      sender,
      senderLamports: 10_000_000,
      recipientLamports: 0,
      onSend: () => Response.json({ jsonrpc: '2.0', id: 1, result: signature }),
    });
    await expect(
      quoteSend({ signer, chain: 'sol', recipient, baseUnits: 500_000n, feeTier: 'medium' })
    ).rejects.toThrow(/holds no SOL yet/);
    await expect(
      quoteSend({ signer, chain: 'sol', recipient, baseUnits: 9_500_000n, feeTier: 'medium' })
    ).rejects.toThrow(/below the 0.00089088 SOL/);
    await expect(
      quoteSend({ signer, chain: 'sol', recipient, baseUnits: 20_000_000n, feeTier: 'medium' })
    ).rejects.toThrow(/Not enough SOL/);

    stubSol({
      sender,
      senderLamports: 2_000_000_000,
      recipientLamports: 5_000_000,
      onSend: () => Response.json({ jsonrpc: '2.0', id: 1, result: signature }),
    });
    const quote = await quoteSend({
      signer,
      chain: 'sol',
      recipient,
      baseUnits: 250_000_000n,
      feeTier: 'medium',
    });
    expect(describeSendQuote(quote).find((row) => row.label === 'Total from wallet')?.value).toBe(
      '0.250005 SOL'
    );
    await expect(executeSend({ signer, quote })).resolves.toMatchObject({
      status: 'accepted',
      txid: signature,
    });
  });
});

describe('SUI quote and send', () => {
  const coin = `0x${'1'.repeat(64)}`;
  const digest = '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin';
  const objectDigest = '9ZHNdhbqspzkYcHKxBT7QH1dBBjhugnJ5kT9UFys4QXM';

  function stubSui(execute: () => Response) {
    const executed: unknown[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      expect(urlOf(input)).toBe(SUI_GRAPHQL_URL);
      const body: unknown = JSON.parse(String(init?.body ?? '{}'));
      const query =
        typeof body === 'object' && body !== null && 'query' in body ? String(body.query) : '';
      if (query.includes('referenceGasPrice')) {
        return Response.json({ data: { epoch: { referenceGasPrice: '750' } } });
      }
      if (query.includes('objects')) {
        return Response.json({
          data: {
            address: {
              objects: {
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes: [
                  {
                    address: coin,
                    version: 1,
                    digest: objectDigest,
                    contents: { json: { id: coin, balance: '5000000000' } },
                  },
                ],
              },
            },
          },
        });
      }
      if (query.includes('executeTransaction')) {
        executed.push(
          typeof body === 'object' && body !== null && 'variables' in body ? body.variables : null
        );
        return execute();
      }
      throw new Error(`unexpected SUI query ${query}`);
    });
    return executed;
  }

  it('shows the likely and most fee, sends, and keeps bytes plus signature when uncertain', async () => {
    const signer = await makeInitializedSigner();
    const recipient = (await signer.getAccount('sui', 1)).address;
    stubSui(() =>
      Response.json({
        data: { executeTransaction: { effects: { digest, status: 'SUCCESS' } } },
      })
    );
    const quote = await quoteSend({
      signer,
      chain: 'sui',
      recipient,
      baseUnits: 1_000_000_000n,
      feeTier: 'medium',
    });
    const rows = describeSendQuote(quote);
    expect(rows.find((row) => row.label === 'Likely fee')?.value).toBe('0.002 SUI');
    expect(rows.find((row) => row.label === 'Most the fee can be')?.value).toBe('0.01 SUI');
    await expect(executeSend({ signer, quote })).resolves.toMatchObject({
      status: 'accepted',
      txid: digest,
    });

    const executed = stubSui(() => new Response('bad gateway', { status: 502 }));
    const result = await executeSend({ signer, quote });
    expect(result.status).toBe('uncertain');
    if (result.status !== 'uncertain' || result.pending.chain !== 'sui') return;
    expect(result.pending.signed.txBytesBase64.length).toBeGreaterThan(0);
    expect(result.pending.signed.signatureBase64.length).toBeGreaterThan(0);

    await rebroadcast(result.pending, result.feeDisplay);
    expect(executed[1]).toEqual(executed[0]);
  });
});

describe('protected coin move', () => {
  it('moves one protected coin intact with a separate cardinal coin paying the fee', async () => {
    const signer = await makeInitializedSigner();
    const protectedTxid = 'a'.repeat(64);
    const feeTxid = 'b'.repeat(64);
    const broadcastTxid = 'c'.repeat(64);

    const verified = indexer({
      status: 'verified',
      provider: 'ord',
      coversUnconfirmed: false,
      byOutpoint: new Map([
        [formatOutpoint(protectedTxid, 0), [{ kind: 'inscription', id: 'ins-7', label: 'Ins #7' }]],
        [formatOutpoint(feeTxid, 0), []],
      ]),
    });

    let broadcastTxHex = '';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = urlOf(input);
      if (url.endsWith('/utxo')) {
        return Response.json([
          { txid: protectedTxid, vout: 0, value: 546, status: { confirmed: true } },
          { txid: feeTxid, vout: 0, value: 80_000, status: { confirmed: true } },
        ]);
      }
      if (url.endsWith('/fee-estimates')) return Response.json({ '6': 5 });
      if (url.endsWith('/tx')) {
        broadcastTxHex = String(init?.body ?? '');
        return new Response(broadcastTxid, { status: 200 });
      }
      throw new Error(`unexpected url ${url}`);
    });

    const signSpy = vi.spyOn(signer, 'signTransaction');
    const quote = await quoteProtectedCoinMove({
      signer,
      protectedCoin: { txid: protectedTxid, vout: 0, valueSats: 546n, confirmed: true },
      recipient: BTC_RECIPIENT,
      feeTier: 'medium',
      indexer: verified,
    });
    // Quoting never signs: the user sees fee and destination first.
    expect(signSpy).not.toHaveBeenCalled();
    expect(quote.recipient).toBe(BTC_RECIPIENT);
    expect(quote.coinValueSats).toBe(546n);
    const res = await executeProtectedCoinMove({ signer, quote, indexer: verified });
    expect(res).toMatchObject({ status: 'accepted', txid: broadcastTxid });
    // Input 0 must be the protected coin (all-0xaa prevout) before the fee coin (all-0xbb prevout).
    const protectedIdx = broadcastTxHex.toLowerCase().indexOf(protectedTxid);
    const feeIdx = broadcastTxHex.toLowerCase().indexOf(feeTxid);
    expect(protectedIdx).toBeGreaterThan(-1);
    expect(feeIdx).toBeGreaterThan(protectedIdx);

    signSpy.mockClear();
    await expect(
      quoteProtectedCoinMove({
        signer,
        protectedCoin: { txid: 'd'.repeat(64), vout: 0, valueSats: 546n, confirmed: true },
        recipient: BTC_RECIPIENT,
        feeTier: 'medium',
        indexer: verified,
      })
    ).rejects.toThrow(/no longer unspent/i);
    expect(signSpy).not.toHaveBeenCalled();
  });
});
