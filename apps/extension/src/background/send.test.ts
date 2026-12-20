import { base64, hex } from '@scure/base';
import { Transaction } from '@scure/btc-signer';
import {
  BTC_HEURISTIC_PROTECTION_NOTICE,
  decodeSuiTransactionData,
  ETH_MAX_SEND_NOTE,
  EthFeeAboveQuoteError,
  formatOutpoint,
  SOL_EMPTIES_ACCOUNT_NOTICE,
  SOL_MAX_SEND_NOTE,
  SUI_GRAPHQL_URL,
  SUI_MAX_SEND_NOTE,
  type BroadcastOutcome,
  type BtcUtxo,
  type BtcUtxoAssetIndexer,
  type EthSendQuote,
  type RebroadcastOutcome,
  type SuiTransferQuote,
} from '@stackr/services';
import { createSigner, type SecureStorage } from '@stackr/signer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createFakeBrowser } from '../test-support/fake-chrome.js';
import {
  createSendService,
  executeExtensionProtectedCoinTransfer,
  parseDecimalBaseUnits,
  SEND_QUOTE_TTL_MS,
  SEND_RETRY_STORAGE_KEY,
  SEND_RETRY_TTL_MS,
  type SendNetwork,
} from './send.js';

const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const COIN_TXID = '1'.repeat(64);
const TXID = 'a'.repeat(64);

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

async function unlockedSigner() {
  const signer = createSigner(createMemoryStorage());
  await signer.initialize(TEST_MNEMONIC);
  return signer;
}

const COIN: BtcUtxo = { txid: COIN_TXID, vout: 0, valueSats: 200_000n, confirmed: true };

function btcNetwork(overrides: Partial<SendNetwork> = {}): Partial<SendNetwork> {
  return {
    fetchBtcUtxos: async () => [COIN],
    fetchBtcFeeRates: async () => ({ fast: 12, medium: 6, slow: 2 }),
    broadcastBtc: async () => ({ status: 'accepted', txid: TXID }),
    ...overrides,
  };
}

const verifiedIndexer: BtcUtxoAssetIndexer = {
  provider: 'ord',
  fetchAddressUtxoAssets: async () => ({
    status: 'verified',
    provider: 'ord',
    coversUnconfirmed: false,
    byOutpoint: new Map([[formatOutpoint(COIN_TXID, 0), []]]),
  }),
};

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

  it('sends BTC without an indexer only after the size-rule notice is acknowledged', async () => {
    const signer = await unlockedSigner();
    const recipient = (await signer.getAccount('btc', 1)).address;
    const broadcast = vi.fn(async (_hex: string): Promise<BroadcastOutcome<string>> => ({
      status: 'accepted',
      txid: TXID,
    }));
    const sends = createSendService({ signer, network: btcNetwork({ broadcastBtc: broadcast }) });

    const quote = await sends.quote({ chain: 'btc', recipient, amountText: '0.001' });
    expect(quote.protectionNotice).toBe(BTC_HEURISTIC_PROTECTION_NOTICE);
    expect(quote.requiresAcknowledgement).toBe(true);
    expect(quote.details.map((detail) => detail.label)).toEqual(['Fee rate', 'Inputs', 'Change']);

    await expect(sends.confirm(quote.quoteId, { acknowledgeHeuristic: false })).rejects.toThrow(
      'Acknowledge the Ordinals and Runes notice'
    );
    expect(broadcast).not.toHaveBeenCalled();

    const again = await sends.quote({ chain: 'btc', recipient, amountText: '0.001' });
    const outcome = await sends.confirm(again.quoteId, { acknowledgeHeuristic: true });
    expect(outcome).toEqual({
      status: 'accepted',
      chain: 'btc',
      txid: TXID,
      feeLabel: again.feeLabel,
    });
    expect(broadcast).toHaveBeenCalledTimes(1);
    expect(broadcast.mock.calls[0]?.[0]).toMatch(/^[0-9a-f]{200,}$/);
  });

  it('keeps BTC sends blocked with a clear message when a configured indexer fails', async () => {
    const signer = await unlockedSigner();
    const recipient = (await signer.getAccount('btc', 1)).address;
    const sends = createSendService({
      signer,
      network: btcNetwork({
        btcIndexer: {
          provider: 'ord',
          fetchAddressUtxoAssets: async () => ({ status: 'failed', reason: 'ord timed out' }),
        },
      }),
    });
    await expect(sends.quote({ chain: 'btc', recipient, amountText: '0.001' })).rejects.toThrow(
      /Bitcoin sends are paused.*ord timed out/
    );
  });

  it('signs the quoted BTC inputs and refuses when a quoted coin is gone', async () => {
    const signer = await unlockedSigner();
    const recipient = (await signer.getAccount('btc', 1)).address;
    let utxos: BtcUtxo[] = [COIN];
    const sends = createSendService({
      signer,
      network: btcNetwork({ btcIndexer: verifiedIndexer, fetchBtcUtxos: async () => utxos }),
    });

    const quote = await sends.quote({ chain: 'btc', recipient, amountText: '0.001' });
    expect(quote.requiresAcknowledgement).toBe(false);
    expect(quote.protectionNotice).toBeNull();

    utxos = [{ ...COIN, txid: '9'.repeat(64) }];
    await expect(sends.confirm(quote.quoteId, { acknowledgeHeuristic: false })).rejects.toThrow(
      'no longer available'
    );
  });

  it('reports an uncertain broadcast, cannot sign the quote twice, and re-sends the same bytes', async () => {
    const signer = await unlockedSigner();
    const recipient = (await signer.getAccount('btc', 1)).address;
    const outcomes: BroadcastOutcome<string>[] = [];
    const broadcast = vi.fn(async (hex: string): Promise<BroadcastOutcome<string>> => {
      const next = outcomes.shift();
      return next ?? { status: 'uncertain', reason: 'no reply within 30s', signed: hex };
    });
    const rebroadcast = vi.fn(async (): Promise<RebroadcastOutcome<string>> => ({
      status: 'accepted',
      txid: TXID,
    }));
    const sends = createSendService({
      signer,
      network: btcNetwork({ broadcastBtc: broadcast, rebroadcastBtc: rebroadcast }),
    });

    const quote = await sends.quote({ chain: 'btc', recipient, amountText: '0.001' });
    const first = await sends.confirm(quote.quoteId, { acknowledgeHeuristic: true });
    expect(first.status).toBe('uncertain');
    if (first.status !== 'uncertain') throw new Error('expected uncertain');

    await expect(sends.confirm(quote.quoteId, { acknowledgeHeuristic: true })).rejects.toThrow(
      'already submitted'
    );

    const checked = await sends.rebroadcast(first.retryId);
    expect(checked).toMatchObject({ status: 'accepted', txid: TXID });
    expect(broadcast).toHaveBeenCalledTimes(1);
    expect(rebroadcast).toHaveBeenCalledWith(broadcast.mock.calls[0]?.[0]);

    await expect(sends.rebroadcast(first.retryId)).rejects.toThrow('no signed transaction');
  });

  it('keeps the signed bytes and Confirm blocked while a re-send stays uncertain', async () => {
    const signer = await unlockedSigner();
    const recipient = (await signer.getAccount('btc', 1)).address;
    const broadcast = vi.fn(async (hex: string): Promise<BroadcastOutcome<string>> => ({
      status: 'uncertain',
      reason: 'no reply within 30s',
      signed: hex,
    }));
    const rebroadcasts: RebroadcastOutcome<string>[] = [];
    const rebroadcast = vi.fn(async (hex: string): Promise<RebroadcastOutcome<string>> => {
      return (
        rebroadcasts.shift() ?? {
          status: 'uncertain',
          reason: 'txn-already-known. Check your activity before sending again.',
          signed: hex,
        }
      );
    });
    const sends = createSendService({
      signer,
      network: btcNetwork({ broadcastBtc: broadcast, rebroadcastBtc: rebroadcast }),
    });
    const quote = await sends.quote({ chain: 'btc', recipient, amountText: '0.001' });
    const first = await sends.confirm(quote.quoteId, { acknowledgeHeuristic: true });
    if (first.status !== 'uncertain') throw new Error('expected uncertain');

    expect(await sends.rebroadcast(first.retryId)).toMatchObject({
      status: 'uncertain',
      retryId: first.retryId,
      reason: expect.stringContaining('Check your activity'),
    });
    rebroadcasts.push({ status: 'accepted', txid: TXID });
    expect(await sends.rebroadcast(first.retryId)).toMatchObject({ status: 'accepted' });
    expect(broadcast).toHaveBeenCalledTimes(1);
  });

  it('forgets signed bytes on clear and after the time limit', async () => {
    const signer = await unlockedSigner();
    const recipient = (await signer.getAccount('btc', 1)).address;
    let clock = 1_000_000;
    const broadcast = vi.fn(async (hex: string): Promise<BroadcastOutcome<string>> => ({
      status: 'uncertain',
      reason: 'no reply within 30s',
      signed: hex,
    }));
    const retryStorage = createFakeBrowser().session;
    const sends = createSendService({
      signer,
      network: btcNetwork({
        broadcastBtc: broadcast,
        rebroadcastBtc: async () => ({ status: 'accepted', txid: TXID }),
      }),
      retryStorage,
      now: () => clock,
    });

    async function uncertainSend(): Promise<string> {
      const quote = await sends.quote({ chain: 'btc', recipient, amountText: '0.001' });
      const outcome = await sends.confirm(quote.quoteId, { acknowledgeHeuristic: true });
      if (outcome.status !== 'uncertain') throw new Error('expected uncertain');
      return outcome.retryId;
    }

    const cleared = await uncertainSend();
    await sends.clear();
    expect(retryStorage.data.has(SEND_RETRY_STORAGE_KEY)).toBe(false);
    await expect(sends.rebroadcast(cleared)).rejects.toThrow('no signed transaction');

    const expired = await uncertainSend();
    clock += SEND_RETRY_TTL_MS + 1;
    await expect(sends.rebroadcast(expired)).rejects.toThrow('no signed transaction');
  });

  it('says a rejected broadcast was not sent', async () => {
    const signer = await unlockedSigner();
    const recipient = (await signer.getAccount('btc', 1)).address;
    const sends = createSendService({
      signer,
      network: btcNetwork({
        broadcastBtc: async () => ({ status: 'rejected', reason: 'dust', httpStatus: 400 }),
      }),
    });
    const quote = await sends.quote({ chain: 'btc', recipient, amountText: '0.001' });
    expect(await sends.confirm(quote.quoteId, { acknowledgeHeuristic: true })).toEqual({
      status: 'rejected',
      chain: 'btc',
      reason: 'dust',
    });
  });

  it('expires a quote after five minutes', async () => {
    const signer = await unlockedSigner();
    const recipient = (await signer.getAccount('btc', 1)).address;
    let now = 1_000;
    const sends = createSendService({ signer, network: btcNetwork(), now: () => now });
    const quote = await sends.quote({ chain: 'btc', recipient, amountText: '0.001' });
    now += SEND_QUOTE_TTL_MS + 1;
    await expect(sends.confirm(quote.quoteId, { acknowledgeHeuristic: true })).rejects.toThrow(
      'expired'
    );
  });

  it('signs STX with the quoted fee as the cap', async () => {
    const signer = await unlockedSigner();
    const recipient = (await signer.getAccount('stx', 1)).address;
    const broadcastStx = vi.fn(async (_hex: string): Promise<BroadcastOutcome<string>> => ({
      status: 'accepted',
      txid: `0x${'b'.repeat(64)}`,
    }));
    const sends = createSendService({
      signer,
      network: {
        quoteStx: async ({ amountMicroStx }) => ({
          amountMicroStx,
          feeMicroStx: 45_000n,
          totalDebitMicroStx: amountMicroStx + 45_000n,
        }),
        fetchStxNonce: async () => 7n,
        broadcastStx,
      },
    });
    const quote = await sends.quote({
      chain: 'stx',
      recipient,
      amountText: '2.5',
      memo: 'stackr test',
    });
    expect(quote).toMatchObject({
      feeLabel: '0.045 STX',
      totalLabel: '2.545 STX',
      details: [{ label: 'Memo', value: 'stackr test' }],
    });
    const outcome = await sends.confirm(quote.quoteId, { acknowledgeHeuristic: false });
    expect(outcome).toMatchObject({ status: 'accepted', feeLabel: '0.045 STX' });
    expect(broadcastStx).toHaveBeenCalledTimes(1);

    await expect(
      sends.quote({ chain: 'stx', recipient, amountText: '1', memo: 'x'.repeat(35) })
    ).rejects.toThrow('34 bytes');
  });

  it('shows the ETH max fee and total, and stops when the fee rose past the quote', async () => {
    const signer = await unlockedSigner();
    const from = (await signer.getAccount('eth', 0)).address;
    const recipient = (await signer.getAccount('eth', 1)).address;
    const gwei = 1_000_000_000n;
    const ethQuote: EthSendQuote = {
      chainId: 1,
      from,
      to: recipient,
      amountWei: 250_000_000_000_000_000n,
      gasLimit: 21_000n,
      baseFeePerGasWei: 10n * gwei,
      maxFeePerGasWei: 22n * gwei,
      maxPriorityFeePerGasWei: 2n * gwei,
      estimatedFeeWei: 21_000n * 12n * gwei,
      maxFeeWei: 21_000n * 22n * gwei,
      totalMaxDebitWei: 250_000_000_000_000_000n + 21_000n * 22n * gwei,
    };
    const broadcastEth = vi.fn(async (_hex: string): Promise<BroadcastOutcome<string>> => ({
      status: 'accepted',
      txid: `0x${'e'.repeat(64)}`,
    }));
    let feeRose = true;
    const sends = createSendService({
      signer,
      network: {
        quoteEth: async () => ethQuote,
        prepareEth: async (quote) => {
          if (feeRose) throw new EthFeeAboveQuoteError(quote.maxFeePerGasWei, 40n * gwei);
          return {
            chainId: quote.chainId,
            gasLimit: quote.gasLimit,
            maxFeePerGasWei: quote.maxFeePerGasWei,
            maxPriorityFeePerGasWei: quote.maxPriorityFeePerGasWei,
          };
        },
        fetchEthNonce: async () => 2,
        broadcastEth,
      },
    });

    const quote = await sends.quote({ chain: 'eth', recipient, amountText: '0.25' });
    expect(quote.details).toContainEqual({ label: 'Max fee', value: '0.000462 ETH' });
    expect(quote.totalLabel).toBe('at most 0.250462 ETH');
    await expect(sends.confirm(quote.quoteId, { acknowledgeHeuristic: false })).rejects.toThrow(
      'fee rose'
    );
    expect(broadcastEth).not.toHaveBeenCalled();

    feeRose = false;
    const fresh = await sends.quote({ chain: 'eth', recipient, amountText: '0.25' });
    const outcome = await sends.confirm(fresh.quoteId, { acknowledgeHeuristic: false });
    expect(outcome).toMatchObject({ status: 'accepted', feeLabel: 'at most 0.000462 ETH' });
    expect(broadcastEth.mock.calls[0]?.[0]).toMatch(/^0x02/);
  });

  it('sends SOL with the base fee and SUI with the quoted gas price and budget', async () => {
    const signer = await unlockedSigner();
    const solRecipient = (await signer.getAccount('sol', 1)).address;
    const suiRecipient = (await signer.getAccount('sui', 1)).address;
    const buildSuiTransfer = vi.fn(async () => ({
      txBytesBase64: 'AQIDBA==',
      gasBudgetMist: 4_000_000n,
    }));
    const sends = createSendService({
      signer,
      network: {
        fetchSolBlockhash: async () => ({
          blockhash: '4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi',
          lastValidBlockHeight: 999,
        }),
        fetchSolLamports: async () => 3_000_000_000n,
        fetchSolRentMinimum: async () => 890_880n,
        broadcastSol: async () => ({ status: 'accepted', txid: 'solsig' }),
        quoteSuiFee: async () => ({
          fee: {
            referenceGasPriceMist: 750n,
            estimatedFeeMist: 2_000_000n,
            gasBudgetMist: 4_000_000n,
          },
          totalMist: 10_000_000_000n,
          feeSource: 'dry-run',
        }),
        buildSuiTransfer,
        broadcastSui: async () => ({ status: 'accepted', txid: 'suidigest' }),
      },
    });

    const sol = await sends.quote({ chain: 'sol', recipient: solRecipient, amountText: '1.5' });
    expect(sol).toMatchObject({ feeLabel: '0.000005 SOL', totalLabel: '1.500005 SOL' });
    expect(await sends.confirm(sol.quoteId, { acknowledgeHeuristic: false })).toMatchObject({
      status: 'accepted',
      txid: 'solsig',
    });

    const sui = await sends.quote({ chain: 'sui', recipient: suiRecipient, amountText: '2' });
    expect(sui.totalLabel).toBe('at most 2.004 SUI');
    expect(await sends.confirm(sui.quoteId, { acknowledgeHeuristic: false })).toMatchObject({
      status: 'accepted',
      txid: 'suidigest',
      feeLabel: 'at most 0.004 SUI',
    });
    expect(buildSuiTransfer).toHaveBeenCalledWith(
      expect.objectContaining({ gasBudgetMist: 4_000_000n, gasPriceMist: 750n })
    );
  });

  it('refuses bad recipients and amounts before any network call', async () => {
    const signer = await unlockedSigner();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const sends = createSendService({ signer });
    await expect(
      sends.quote({ chain: 'btc', recipient: 'not-a-btc-address', amountText: '0.001' })
    ).rejects.toThrow();
    const recipient = (await signer.getAccount('eth', 1)).address;
    await expect(sends.quote({ chain: 'eth', recipient, amountText: '0' })).rejects.toThrow(
      'positive ETH amount'
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('moves a single protected coin using a separate cardinal coin for fees', async () => {
    const signer = await unlockedSigner();
    const sender = await signer.getAccount('btc', 0);
    const recipient = (await signer.getAccount('btc', 1)).address;
    const protectedTxid = '2'.repeat(64);
    const cardinalTxid = '3'.repeat(64);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith(`/address/${encodeURIComponent(sender.address)}/utxo`)) {
        return Response.json([
          { txid: protectedTxid, vout: 0, value: 546, status: { confirmed: true } },
          { txid: cardinalTxid, vout: 0, value: 80_000, status: { confirmed: true } },
        ]);
      }
      if (url.endsWith('/fee-estimates')) {
        return Response.json({ '6': 6 });
      }
      if (url.endsWith('/tx') && init?.method === 'POST') {
        return new Response(TXID, { status: 200 });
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
    expect(moved.txid).toBe(TXID);
  });
});

describe('extension max send', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('BTC: spends every clean coin with no change, and confirm signs the quoted amount', async () => {
    const signer = await unlockedSigner();
    const broadcastBtc = vi.fn(async (_hex: string): Promise<BroadcastOutcome<string>> => ({
      status: 'accepted',
      txid: TXID,
    }));
    const sends = createSendService({
      signer,
      network: btcNetwork({ btcIndexer: verifiedIndexer, broadcastBtc }),
    });
    const quote = await sends.quote({
      chain: 'btc',
      recipient: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
      amountText: 'ignored',
      max: true,
    });
    // 1 input, 1 output: 111 vB at 6 sat/vB = 666 sats.
    expect(quote).toMatchObject({
      amountText: '0.00199334',
      feeLabel: '0.00000666 BTC (666 sats)',
      totalLabel: '0.002 BTC (200000 sats)',
    });
    expect(quote.details).toContainEqual({ label: 'Change', value: '0 BTC (0 sats)' });
    await expect(
      sends.confirm(quote.quoteId, { acknowledgeHeuristic: false })
    ).resolves.toMatchObject({ status: 'accepted', txid: TXID });
    expect(broadcastBtc).toHaveBeenCalledTimes(1);
    const signedHex = broadcastBtc.mock.calls[0]?.[0] ?? '';
    const tx = Transaction.fromRaw(hex.decode(signedHex));
    expect(tx.inputsLength).toBe(1);
    // One output and no change: the recipient gets exactly the quoted amount.
    expect(tx.outputsLength).toBe(1);
    expect(tx.getOutput(0).amount).toBe(199_334n);
  });

  it('STX: unlocked balance minus the quoted fee', async () => {
    const signer = await unlockedSigner();
    const recipient = (await signer.getAccount('stx', 1)).address;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/v2/fees/transfer')) return new Response('250');
      if (url.endsWith('/stx')) return Response.json({ balance: '2000000', locked: '0' });
      if (url.endsWith('/nonces')) {
        return Response.json({ last_mempool_tx_nonce: null, last_executed_tx_nonce: 6 });
      }
      throw new Error(`unexpected url ${url}`);
    });
    const sends = createSendService({
      signer,
      network: {
        fetchStxNonce: async () => 7n,
        broadcastStx: async () => ({ status: 'accepted', txid: `0x${'b'.repeat(64)}` }),
      },
    });
    const quote = await sends.quote({ chain: 'stx', recipient, amountText: '', max: true });
    expect(quote).toMatchObject({
      amountText: '1.955',
      feeLabel: '0.045 STX',
      totalLabel: '2 STX',
    });
    await expect(
      sends.confirm(quote.quoteId, { acknowledgeHeuristic: false })
    ).resolves.toMatchObject({ status: 'accepted', feeLabel: '0.045 STX' });
  });

  it('ETH: balance minus the most the fee can be, with the note', async () => {
    const signer = await unlockedSigner();
    const recipient = (await signer.getAccount('eth', 1)).address;
    const quoteEthMax = vi.fn(async ({ from, to }: { from: string; to: string }) => {
      const gwei = 1_000_000_000n;
      const maxFeeWei = 21_000n * 22n * gwei;
      const balance = 10n ** 18n;
      const ethQuote: EthSendQuote = {
        chainId: 1,
        from,
        to,
        amountWei: balance - maxFeeWei,
        gasLimit: 21_000n,
        baseFeePerGasWei: 10n * gwei,
        maxFeePerGasWei: 22n * gwei,
        maxPriorityFeePerGasWei: 2n * gwei,
        estimatedFeeWei: 21_000n * 12n * gwei,
        maxFeeWei,
        totalMaxDebitWei: balance,
      };
      return ethQuote;
    });
    const sends = createSendService({ signer, network: { quoteEthMax } });
    const quote = await sends.quote({ chain: 'eth', recipient, amountText: '', max: true });
    expect(quote).toMatchObject({
      amountText: '0.999538',
      amountLabel: '0.999538 ETH',
      totalLabel: 'at most 1 ETH',
      maxNote: ETH_MAX_SEND_NOTE,
    });
  });

  it('SOL: empties the account and reads rent from the network for every check', async () => {
    const signer = await unlockedSigner();
    const sender = (await signer.getAccount('sol', 0)).address;
    const recipient = (await signer.getAccount('sol', 1)).address;
    function solNetwork(senderLamports: bigint, recipientLamports: bigint): Partial<SendNetwork> {
      return {
        fetchSolLamports: async (address) =>
          address === sender ? senderLamports : recipientLamports,
        fetchSolRentMinimum: async () => 1_000_000n,
        fetchSolBlockhash: async () => ({
          blockhash: '4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi',
          lastValidBlockHeight: 999,
        }),
        broadcastSol: async () => ({ status: 'accepted', txid: 'solsig' }),
      };
    }

    const sends = createSendService({ signer, network: solNetwork(2_000_000_000n, 1n) });
    const quote = await sends.quote({ chain: 'sol', recipient, amountText: '', max: true });
    expect(quote).toMatchObject({
      amountText: '1.999995',
      feeLabel: '0.000005 SOL',
      totalLabel: '2 SOL',
      maxNote: SOL_MAX_SEND_NOTE,
      notice: SOL_EMPTIES_ACCOUNT_NOTICE,
    });
    await expect(
      sends.confirm(quote.quoteId, { acknowledgeHeuristic: false })
    ).resolves.toMatchObject({ status: 'accepted', txid: 'solsig' });

    const funded = createSendService({ signer, network: solNetwork(10_000_000n, 1n) });
    await expect(
      funded.quote({ chain: 'sol', recipient, amountText: '0.009995' })
    ).resolves.toMatchObject({ notice: SOL_EMPTIES_ACCOUNT_NOTICE });
    const partial = await funded.quote({ chain: 'sol', recipient, amountText: '0.001' });
    expect(partial.notice).toBeUndefined();

    const empty = createSendService({ signer, network: solNetwork(10_000_000n, 0n) });
    await expect(empty.quote({ chain: 'sol', recipient, amountText: '0.00095' })).rejects.toThrow(
      'must receive at least 0.001 SOL'
    );
    await expect(empty.quote({ chain: 'sol', recipient, amountText: '0.009' })).rejects.toThrow(
      'leave 0.000995 SOL, below the 0.001 SOL'
    );
    await expect(empty.quote({ chain: 'sol', recipient, amountText: '0.01' })).rejects.toThrow(
      'Not enough SOL'
    );
    // To itself only the fee leaves, so neither the rent check nor the notes apply.
    const self = createSendService({ signer, network: solNetwork(10_000_000n, 0n) });
    const selfTyped = await self.quote({ chain: 'sol', recipient: sender, amountText: '0.0095' });
    expect(selfTyped.amountText).toBe('0.0095');
    expect(selfTyped.notice).toBeUndefined();
    const selfMax = await self.quote({
      chain: 'sol',
      recipient: sender,
      amountText: '',
      max: true,
    });
    expect(selfMax.amountText).toBe('0.009995');
    expect(selfMax.notice).toBeUndefined();
    expect(selfMax.maxNote).toBeUndefined();

    await expect(
      createSendService({ signer, network: solNetwork(900_000n, 0n) }).quote({
        chain: 'sol',
        recipient,
        amountText: '',
        max: true,
      })
    ).rejects.toThrow('After the fee only 0.000895 SOL is left to send');
  });

  it('SUI: coin total minus the dry-run budget, and confirm signs that budget', async () => {
    const signer = await unlockedSigner();
    const sender = (await signer.getAccount('sui', 0)).address;
    const recipient = (await signer.getAccount('sui', 1)).address;
    const coinId = `0x${'c'.repeat(64)}`;
    // The real builder reads the sender's coins over GraphQL; nothing else may be fetched.
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const body: unknown = JSON.parse(String(init?.body ?? '{}'));
      const query =
        typeof body === 'object' && body !== null && 'query' in body ? String(body.query) : '';
      if (url !== SUI_GRAPHQL_URL || !query.includes('objects(')) {
        throw new Error(`unexpected fetch ${url}`);
      }
      return Response.json({
        data: {
          address: {
            objects: {
              pageInfo: { hasNextPage: false, endCursor: null },
              nodes: [
                {
                  address: coinId,
                  version: 7,
                  digest: '9ZHNdhbqspzkYcHKxBT7QH1dBBjhugnJ5kT9UFys4QXM',
                  contents: { json: { balance: '5000000000' } },
                },
              ],
            },
          },
        },
      });
    });
    const suiQuote: SuiTransferQuote = {
      fee: { referenceGasPriceMist: 100n, estimatedFeeMist: 1_088_099n, gasBudgetMist: 3_114_000n },
      totalMist: 5_000_000_000n,
      feeSource: 'dry-run',
    };
    const quoteSuiFee = vi.fn(async () => suiQuote);
    const broadcastSui = vi.fn(
      async (_signed: {
        txBytesBase64: string;
        signatureBase64: string;
      }): Promise<BroadcastOutcome<{ txBytesBase64: string; signatureBase64: string }>> => ({
        status: 'accepted',
        txid: 'suidigest',
      })
    );
    const sends = createSendService({ signer, network: { quoteSuiFee, broadcastSui } });
    const quote = await sends.quote({ chain: 'sui', recipient, amountText: '', max: true });
    expect(quoteSuiFee).toHaveBeenCalledWith(expect.objectContaining({ amountMist: 'max' }));
    expect(quote).toMatchObject({
      amountText: '4.996886',
      totalLabel: 'at most 5 SUI',
      maxNote: SUI_MAX_SEND_NOTE,
    });
    await expect(
      sends.confirm(quote.quoteId, { acknowledgeHeuristic: false })
    ).resolves.toMatchObject({ status: 'accepted', txid: 'suidigest' });

    expect(broadcastSui).toHaveBeenCalledTimes(1);
    const signed = broadcastSui.mock.calls[0]?.[0];
    expect(signed?.signatureBase64.length).toBeGreaterThan(0);
    const tx = decodeSuiTransactionData(base64.decode(signed?.txBytesBase64 ?? ''));
    expect(tx.sender).toBe(sender.toLowerCase());
    expect(tx.gasBudgetMist).toBe(3_114_000n);
    expect(tx.gasPriceMist).toBe(100n);
    expect(tx.gasPayment.map((coin) => coin.objectId)).toEqual([coinId]);
    // Inputs are [recipient, amount]; the amount is a little-endian u64.
    expect(`0x${hex.encode(tx.pureInputs[0] ?? new Uint8Array())}`).toBe(recipient.toLowerCase());
    const amountBytes = tx.pureInputs[1] ?? new Uint8Array();
    expect(new DataView(amountBytes.buffer, amountBytes.byteOffset, 8).getBigUint64(0, true)).toBe(
      4_996_886_000n
    );
    // The budget plus the amount is the whole coin: nothing is left over.
    expect(4_996_886_000n + tx.gasBudgetMist).toBe(5_000_000_000n);
  });
});
