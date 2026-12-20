import {
  formatOutpoint,
  resetSolRentExemptMinimumCache,
  SOL_NETWORK_BUSY_MESSAGE,
  SUI_GRAPHQL_URL,
  type BtcUtxoAssetIndexer,
} from '@stackr/services';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createSigner } from './contracts/signer';
import {
  canSendFromRow,
  describeSendQuote,
  ETH_MAX_SEND_NOTE,
  executeSend,
  quoteAmountText,
  quoteSend,
  SOL_MAX_SEND_NOTE,
  SUI_MAX_SEND_NOTE,
} from './send-flow';

const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const BTC_RECIPIENT = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const STX_RECIPIENT = 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7';
const ETH_RECIPIENT = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const CLEAN_TXID = 'a'.repeat(64);
const SECOND_TXID = 'b'.repeat(64);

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

function bodyOf(init: RequestInit | undefined): unknown {
  return JSON.parse(String(init?.body ?? '{}'));
}

function rpcMethod(init: RequestInit | undefined): string {
  const body = bodyOf(init);
  if (typeof body === 'object' && body !== null && 'method' in body) return String(body.method);
  return '';
}

function firstParam(init: RequestInit | undefined): string {
  const body = bodyOf(init);
  if (typeof body === 'object' && body !== null && 'params' in body && Array.isArray(body.params)) {
    return String(body.params[0]);
  }
  return '';
}

afterEach(() => {
  vi.restoreAllMocks();
  resetSolRentExemptMinimumCache();
});

describe('balance rows', () => {
  it('offers Send on every chain the send flow supports', () => {
    for (const chain of ['btc', 'stx', 'eth', 'sol', 'sui']) {
      expect(canSendFromRow(chain)).toBe(true);
    }
    expect(canSendFromRow('doge')).toBe(false);
  });
});

describe('BTC max', () => {
  const indexer: BtcUtxoAssetIndexer = {
    provider: 'ord',
    fetchAddressUtxoAssets: async () => ({
      status: 'verified',
      provider: 'ord',
      coversUnconfirmed: false,
      byOutpoint: new Map([
        [formatOutpoint(CLEAN_TXID, 0), []],
        [formatOutpoint(SECOND_TXID, 1), []],
      ]),
    }),
  };

  it('spends every clean coin with no change and signs the quoted amount', async () => {
    const signer = await makeInitializedSigner();
    const txid = 'c'.repeat(64);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = urlOf(input);
      if (url.endsWith('/utxo')) {
        return Response.json([
          { txid: CLEAN_TXID, vout: 0, value: 200_000, status: { confirmed: true } },
          { txid: SECOND_TXID, vout: 1, value: 50_000, status: { confirmed: true } },
        ]);
      }
      if (url.endsWith('/fee-estimates')) return Response.json({ '6': 5 });
      if (url.endsWith('/tx')) return new Response(txid);
      throw new Error(`unexpected url ${url}`);
    });

    const quote = await quoteSend({
      signer,
      chain: 'btc',
      recipient: BTC_RECIPIENT,
      baseUnits: 0n,
      feeTier: 'medium',
      indexer,
      max: true,
    });
    // 2 inputs, 1 output: 169 vB at 5 sat/vB = 845 sats.
    expect(quoteAmountText(quote)).toBe('0.00249155');
    const rows = describeSendQuote(quote);
    expect(rows.find((row) => row.label === 'Network fee')?.value).toBe(
      '0.00000845 BTC (845 sats)'
    );
    expect(rows.find((row) => row.label === 'Change back to you')?.value).toBe('0 BTC');
    expect(rows.find((row) => row.label === 'Total from wallet')?.value).toBe('0.0025 BTC');
    await expect(executeSend({ signer, quote, indexer })).resolves.toMatchObject({
      status: 'accepted',
      txid,
    });
  });
});

describe('STX max', () => {
  it('sends the unlocked balance minus the fee', async () => {
    const signer = await makeInitializedSigner();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = urlOf(input);
      if (url.endsWith('/v2/fees/transfer')) return new Response('2');
      if (url.endsWith('/stx')) return Response.json({ balance: '3000000', locked: '1000000' });
      if (url.endsWith('/nonces')) {
        return Response.json({
          possible_next_nonce: 0,
          last_mempool_tx_nonce: null,
          last_executed_tx_nonce: null,
        });
      }
      if (url.endsWith('/v2/transactions')) return new Response(`"${'f'.repeat(64)}"`);
      throw new Error(`unexpected url ${url}`);
    });
    const quote = await quoteSend({
      signer,
      chain: 'stx',
      recipient: STX_RECIPIENT,
      baseUnits: 0n,
      feeTier: 'medium',
      max: true,
    });
    expect(quoteAmountText(quote)).toBe('1.99964');
    expect(describeSendQuote(quote).find((row) => row.label === 'Total from wallet')?.value).toBe(
      '2 STX'
    );
    await expect(executeSend({ signer, quote })).resolves.toMatchObject({ status: 'accepted' });
  });

  it('still checks the memo', async () => {
    const signer = await makeInitializedSigner();
    await expect(
      quoteSend({
        signer,
        chain: 'stx',
        recipient: STX_RECIPIENT,
        baseUnits: 0n,
        feeTier: 'medium',
        memo: 'x'.repeat(35),
        max: true,
      })
    ).rejects.toThrow(/Memo is 35 bytes/);
  });
});

describe('ETH max', () => {
  it('sends the balance minus the most the fee can be, and explains it', async () => {
    const signer = await makeInitializedSigner();
    const hash = `0x${'e'.repeat(64)}`;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      const method = rpcMethod(init);
      const reply = (result: unknown) => Response.json({ jsonrpc: '2.0', id: 1, result });
      if (method === 'eth_chainId') return reply('0x1');
      if (method === 'eth_getBalance') return reply(`0x${(10n ** 17n).toString(16)}`);
      if (method === 'eth_getCode') return reply('0x');
      if (method === 'eth_getTransactionCount') return reply('0x3');
      if (method === 'eth_getBlockByNumber') return reply({ baseFeePerGas: '0x3b9aca00' });
      if (method === 'eth_maxPriorityFeePerGas') return reply('0x3b9aca00');
      if (method === 'eth_sendRawTransaction') return reply(hash);
      throw new Error(`unexpected ETH RPC method ${method}`);
    });
    const quote = await quoteSend({
      signer,
      chain: 'eth',
      recipient: ETH_RECIPIENT,
      baseUnits: 0n,
      feeTier: 'medium',
      max: true,
    });
    // Max fee: 21,000 gas x (2 x 1 gwei base + 1 gwei tip) = 0.000063 ETH.
    expect(quoteAmountText(quote)).toBe('0.099937');
    const rows = describeSendQuote(quote);
    expect(rows.find((row) => row.label === 'Most from wallet')?.value).toBe('0.1 ETH');
    expect(rows.at(-1)).toEqual({ label: 'Max send', value: ETH_MAX_SEND_NOTE });
    await expect(executeSend({ signer, quote })).resolves.toMatchObject({
      status: 'accepted',
      txid: hash,
    });
  });
});

describe('SOL max and rent', () => {
  const blockhash = '4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi';
  const signature =
    '5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW';

  function stubSol(params: {
    sender: string;
    senderLamports: number;
    recipientLamports: number;
    rent: () => Response;
  }) {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      const method = rpcMethod(init);
      const reply = (result: unknown) => Response.json({ jsonrpc: '2.0', id: 1, result });
      if (method === 'getBalance') {
        return reply({
          value:
            firstParam(init) === params.sender ? params.senderLamports : params.recipientLamports,
        });
      }
      if (method === 'getMinimumBalanceForRentExemption') return params.rent();
      if (method === 'getLatestBlockhash') {
        return reply({ value: { blockhash, lastValidBlockHeight: 100 } });
      }
      if (method === 'sendTransaction') return reply(signature);
      throw new Error(`unexpected SOL RPC method ${method}`);
    });
  }

  const networkRent = () => Response.json({ jsonrpc: '2.0', id: 1, result: 1_000_000 });

  it('reads the rent minimum from the network for the sender and recipient checks', async () => {
    const signer = await makeInitializedSigner();
    const sender = (await signer.getAccount('sol', 0)).address;
    const recipient = (await signer.getAccount('sol', 1)).address;
    stubSol({ sender, senderLamports: 10_000_000, recipientLamports: 0, rent: networkRent });
    // 950,000 clears the 890,880 constant but not the network's 1,000,000.
    await expect(
      quoteSend({ signer, chain: 'sol', recipient, baseUnits: 950_000n, feeTier: 'medium' })
    ).rejects.toThrow(/must receive at least 0.001 SOL/);
    await expect(
      quoteSend({ signer, chain: 'sol', recipient, baseUnits: 9_000_000n, feeTier: 'medium' })
    ).rejects.toThrow(/leave 0.000995 SOL, below the 0.001 SOL/);
  });

  it('falls back to the constant when the network cannot answer', async () => {
    const signer = await makeInitializedSigner();
    const sender = (await signer.getAccount('sol', 0)).address;
    const recipient = (await signer.getAccount('sol', 1)).address;
    stubSol({
      sender,
      senderLamports: 10_000_000,
      recipientLamports: 0,
      rent: () => new Response('busy', { status: 429 }),
    });
    await expect(
      quoteSend({ signer, chain: 'sol', recipient, baseUnits: 890_879n, feeTier: 'medium' })
    ).rejects.toThrow(/at least 0.00089088 SOL/);
    await expect(
      quoteSend({ signer, chain: 'sol', recipient, baseUnits: 890_880n, feeTier: 'medium' })
    ).resolves.toMatchObject({ amountLamports: 890_880n });
  });

  it('max empties the account, never leaving a balance below rent, and says so', async () => {
    const signer = await makeInitializedSigner();
    const sender = (await signer.getAccount('sol', 0)).address;
    const recipient = (await signer.getAccount('sol', 1)).address;
    stubSol({ sender, senderLamports: 2_000_000_000, recipientLamports: 1, rent: networkRent });
    const quote = await quoteSend({
      signer,
      chain: 'sol',
      recipient,
      baseUnits: 0n,
      feeTier: 'medium',
      max: true,
    });
    expect(quote).toMatchObject({
      amountLamports: 1_999_995_000n,
      feeLamports: 5_000n,
      totalDebitLamports: 2_000_000_000n,
    });
    expect(describeSendQuote(quote).at(-1)).toEqual({
      label: 'Max send',
      value: SOL_MAX_SEND_NOTE,
    });
    await expect(executeSend({ signer, quote })).resolves.toMatchObject({
      status: 'accepted',
      txid: signature,
    });
  });

  it('max explains when an empty recipient needs more than the account holds', async () => {
    const signer = await makeInitializedSigner();
    const sender = (await signer.getAccount('sol', 0)).address;
    const recipient = (await signer.getAccount('sol', 1)).address;
    stubSol({ sender, senderLamports: 900_000, recipientLamports: 0, rent: networkRent });
    await expect(
      quoteSend({ signer, chain: 'sol', recipient, baseUnits: 0n, feeTier: 'medium', max: true })
    ).rejects.toThrow(/must receive at least 0.001 SOL. After the fee only 0.000895 SOL is left/);
    stubSol({ sender, senderLamports: 5_000, recipientLamports: 1, rent: networkRent });
    await expect(
      quoteSend({ signer, chain: 'sol', recipient, baseUnits: 0n, feeTier: 'medium', max: true })
    ).rejects.toThrow(/Not enough SOL to cover the 0.000005 SOL network fee/);
  });

  it('says the network is busy when the public RPC answers 429', async () => {
    const signer = await makeInitializedSigner();
    const recipient = (await signer.getAccount('sol', 1)).address;
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('busy', { status: 429 }));
    await expect(
      quoteSend({ signer, chain: 'sol', recipient, baseUnits: 1_000_000n, feeTier: 'medium' })
    ).rejects.toThrow(SOL_NETWORK_BUSY_MESSAGE);
  });
});

describe('SUI max', () => {
  const coin = `0x${'1'.repeat(64)}`;
  const objectDigest = '9ZHNdhbqspzkYcHKxBT7QH1dBBjhugnJ5kT9UFys4QXM';
  const digest = '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin';

  it('sends the coin total minus the dry-run gas budget, and signs that budget', async () => {
    const signer = await makeInitializedSigner();
    const recipient = (await signer.getAccount('sui', 1)).address;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      expect(urlOf(input)).toBe(SUI_GRAPHQL_URL);
      const body = bodyOf(init);
      const query =
        typeof body === 'object' && body !== null && 'query' in body ? String(body.query) : '';
      if (query.includes('referenceGasPrice')) {
        return Response.json({ data: { epoch: { referenceGasPrice: '100' } } });
      }
      if (query.includes('simulateTransaction')) {
        return Response.json({
          data: {
            simulateTransaction: {
              effects: {
                status: 'SUCCESS',
                gasEffects: {
                  gasSummary: {
                    computationCost: 100000,
                    storageCost: 1976000,
                    storageRebate: 987901,
                  },
                },
              },
            },
          },
        });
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
        return Response.json({
          data: { executeTransaction: { effects: { digest, status: 'SUCCESS' } } },
        });
      }
      throw new Error(`unexpected SUI query ${query}`);
    });
    const signSpy = vi.spyOn(signer, 'signTransaction');
    const quote = await quoteSend({
      signer,
      chain: 'sui',
      recipient,
      baseUnits: 0n,
      feeTier: 'medium',
      max: true,
    });
    expect(quote).toMatchObject({ amountMist: 4_996_886_000n, totalMaxDebitMist: 5_000_000_000n });
    const rows = describeSendQuote(quote);
    expect(rows.find((row) => row.label === 'Most the fee can be')?.value).toBe('0.003114 SUI');
    expect(rows.at(-1)).toEqual({ label: 'Max send', value: SUI_MAX_SEND_NOTE });
    await expect(executeSend({ signer, quote })).resolves.toMatchObject({
      status: 'accepted',
      txid: digest,
    });
    expect(signSpy).toHaveBeenCalledTimes(1);
  });
});
