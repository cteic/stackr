import { validateAddress } from '@stackr/models';
import {
  broadcastBtcTx,
  broadcastBtcTxOutcome,
  broadcastEthTxOutcome,
  broadcastSolTxOutcome,
  broadcastStxTxOutcome,
  broadcastSuiTxOutcome,
  BtcAssetVerificationError,
  buildSuiTransferTxBytes,
  classifyBtcUtxos,
  ETH_MAX_SEND_NOTE,
  fetchBtcFeeRates,
  fetchBtcUtxos,
  fetchEthNonce,
  fetchSolBalance,
  fetchSolLatestBlockhash,
  fetchSolRentExemptMinimum,
  fetchStxAccountNonce,
  maxSolSend,
  maxSuiSend,
  planBtcSendFromQuote,
  prepareEthSendFromQuote,
  quoteBtcMaxSend,
  quoteBtcSend,
  quoteEthMaxSend,
  quoteEthSend,
  quoteStxMaxSend,
  quoteStxSend,
  quoteSuiTransferFee,
  rebroadcastBtcTxOutcome,
  rebroadcastEthTxOutcome,
  rebroadcastSolTxOutcome,
  rebroadcastStxTxOutcome,
  rebroadcastSuiTxOutcome,
  selectProtectedCoinTransferUtxos,
  SOL_BASE_FEE_LAMPORTS,
  SOL_MAX_SEND_NOTE,
  solEmptiesAccountNotice,
  solRentProblem,
  SUI_MAX_SEND_NOTE,
  unconfiguredUtxoAssetIndexer,
  type BroadcastOutcome,
  type BtcSendQuote,
  type BtcUtxo,
  type BtcUtxoAssetIndexer,
  type EthSendQuote,
  type RebroadcastOutcome,
  type StxSendQuote,
  type SuiFeeEstimate,
} from '@stackr/services';
import {
  buildUnsignedBtcPsbt,
  buildUnsignedEthTransfer,
  buildUnsignedSolTransfer,
  buildUnsignedStxTransfer,
  type SignerChain,
  type StackrSigner,
} from '@stackr/signer';
import { z } from 'zod';

import type { ChromeStorageArea } from '../chrome-types.js';
import type { SendOutcomeView, SendQuoteView } from '../messages.js';

const BTC_DECIMALS = 8;
const STX_DECIMALS = 6;
const ETH_DECIMALS = 18;
const SOL_DECIMALS = 9;
const SUI_DECIMALS = 9;
const STX_MAX_MEMO_BYTES = 34;
/** A quote older than this must be reviewed again before it can be signed. */
export const SEND_QUOTE_TTL_MS = 5 * 60_000;
/** How long a signed transaction is kept for "Check again". */
export const SEND_RETRY_TTL_MS = 30 * 60_000;
export const SEND_RETRY_STORAGE_KEY = 'stackr.sendRetries.v1';

export type BtcFeeTier = 'slow' | 'medium' | 'fast';

export interface ExtensionProtectedCoinTransferParams {
  signer: StackrSigner;
  protectedCoin: BtcUtxo;
  recipient: string;
  feeTier: BtcFeeTier;
  accountIndex?: number;
  indexer?: BtcUtxoAssetIndexer;
  unprotectedAssetIds?: ReadonlySet<string>;
}

export interface ExtensionBtcSendResult {
  txid: string;
  feeSats: string;
}

/**
 * Parse a plain base-10 decimal string into integer base units using exact
 * BigInt arithmetic. Rejects negative numbers, scientific notation, invalid
 * syntax, and inputs exceeding `decimals` fractional digits.
 */
export function parseDecimalBaseUnits(text: string, decimals: number): bigint | null {
  if (!Number.isInteger(decimals) || decimals < 0) {
    return null;
  }

  const trimmed = text.trim();
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(trimmed)) {
    return null;
  }

  const [wholePart = '', fracPart = ''] = trimmed.split('.');
  if (fracPart.length > decimals) {
    return null;
  }

  const scale = 10n ** BigInt(decimals);
  const whole = wholePart.length > 0 ? BigInt(wholePart) : 0n;
  const paddedFrac = decimals > 0 ? fracPart.padEnd(decimals, '0') : '';
  const frac = paddedFrac.length > 0 ? BigInt(paddedFrac) : 0n;

  return whole * scale + frac;
}

export function formatBaseUnitsExact(units: bigint, decimals: number): string {
  if (decimals <= 0) return units.toString();
  const scale = 10n ** BigInt(decimals);
  const whole = units / scale;
  const frac = (units % scale).toString().padStart(decimals, '0').replace(/0+$/, '');
  return frac.length > 0 ? `${whole.toString()}.${frac}` : whole.toString();
}

export async function executeExtensionProtectedCoinTransfer(
  params: ExtensionProtectedCoinTransferParams
): Promise<ExtensionBtcSendResult> {
  const recipient = params.recipient.trim();
  const validation = validateAddress('btc', recipient);
  if (!validation.valid) {
    throw new Error(validation.error ?? 'Invalid BTC recipient address');
  }

  if (params.feeTier !== 'slow' && params.feeTier !== 'medium' && params.feeTier !== 'fast') {
    throw new Error('Invalid BTC fee tier');
  }

  const accountIndex = params.accountIndex ?? 0;
  const senderAccount = await params.signer.getAccount('btc', accountIndex);
  const indexer = params.indexer ?? unconfiguredUtxoAssetIndexer;

  const [utxos, feeRates, indexResult] = await Promise.all([
    fetchBtcUtxos(senderAccount.address),
    fetchBtcFeeRates(),
    indexer.fetchAddressUtxoAssets(senderAccount.address),
  ]);

  if (indexResult.status !== 'verified') {
    throw new Error(
      `Cannot move protected coin while asset verification is unavailable: ${indexResult.reason}`
    );
  }

  const targetOutpoint = `${params.protectedCoin.txid.toLowerCase()}:${params.protectedCoin.vout}`;
  const liveProtectedCoin = utxos.find(
    (u) => `${u.txid.toLowerCase()}:${u.vout}` === targetOutpoint
  );
  if (liveProtectedCoin === undefined) {
    throw new Error(
      `Selected protected coin ${targetOutpoint} is no longer unspent. Refresh and try again.`
    );
  }

  const classified = classifyBtcUtxos({
    utxos,
    indexResult,
    unprotectedAssetIds: params.unprotectedAssetIds,
  });

  const plan = selectProtectedCoinTransferUtxos({
    protectedCoin: liveProtectedCoin,
    cardinalUtxos: classified.cardinal,
    feeRateSatPerVbyte: feeRates[params.feeTier],
  });

  const { psbtBase64 } = buildUnsignedBtcPsbt({
    inputs: plan.inputs.map((utxo) => ({
      txid: utxo.txid,
      vout: utxo.vout,
      valueSats: utxo.valueSats,
    })),
    senderXOnlyPublicKeyHex: senderAccount.publicKey,
    recipientAddress: recipient,
    amountSats: plan.recipientAmountSats,
    changeAddress: senderAccount.address,
    changeSats: plan.changeSats,
  });

  const signed = await params.signer.signTransaction('btc', accountIndex, { psbtBase64 });
  if (signed.kind !== 'transaction' || signed.encoding !== 'hex') {
    throw new Error('BTC transaction could not be finalized for broadcast');
  }

  const { txid } = await broadcastBtcTx(signed.signedTransaction);
  return {
    txid,
    feeSats: plan.feeSats.toString(),
  };
}

// ---------------------------------------------------------------------------
// Quote, confirm, re-broadcast
// ---------------------------------------------------------------------------

export interface SendQuoteInput {
  chain: SignerChain;
  recipient: string;
  amountText: string;
  feeTier?: BtcFeeTier;
  memo?: string;
  /**
   * Send the largest amount that leaves exactly the fee. `amountText` is
   * ignored: the quote computes the amount, and confirm signs that amount.
   */
  max?: boolean;
}

type StoredQuote =
  | { chain: 'btc'; quote: BtcSendQuote }
  | { chain: 'stx'; quote: StxSendQuote; recipient: string; memo: string }
  | { chain: 'eth'; quote: EthSendQuote }
  | { chain: 'sol'; recipient: string; amountLamports: bigint; feeLamports: bigint }
  | { chain: 'sui'; recipient: string; amountMist: bigint; fee: SuiFeeEstimate };

interface QuoteEntry {
  stored: StoredQuote;
  createdAt: number;
}

const SuiSignedSchema = z.object({ txBytesBase64: z.string(), signatureBase64: z.string() });

const RetryEntrySchema = z.discriminatedUnion('chain', [
  z.object({
    chain: z.literal('btc'),
    signed: z.string(),
    feeLabel: z.string(),
    createdAt: z.number(),
  }),
  z.object({
    chain: z.literal('stx'),
    signed: z.string(),
    feeLabel: z.string(),
    createdAt: z.number(),
  }),
  z.object({
    chain: z.literal('eth'),
    signed: z.string(),
    feeLabel: z.string(),
    createdAt: z.number(),
  }),
  z.object({
    chain: z.literal('sol'),
    signed: z.string(),
    feeLabel: z.string(),
    createdAt: z.number(),
  }),
  z.object({
    chain: z.literal('sui'),
    signed: SuiSignedSchema,
    feeLabel: z.string(),
    createdAt: z.number(),
  }),
]);

type RetryEntry = z.infer<typeof RetryEntrySchema>;

const RetryStoreSchema = z.record(z.string(), RetryEntrySchema);

/** Network calls a send makes; tests replace them. */
export interface SendNetwork {
  fetchBtcUtxos: typeof fetchBtcUtxos;
  fetchBtcFeeRates: typeof fetchBtcFeeRates;
  btcIndexer: BtcUtxoAssetIndexer;
  broadcastBtc: typeof broadcastBtcTxOutcome;
  quoteStx: typeof quoteStxSend;
  quoteStxMax: typeof quoteStxMaxSend;
  fetchStxNonce: typeof fetchStxAccountNonce;
  broadcastStx: typeof broadcastStxTxOutcome;
  quoteEth: typeof quoteEthSend;
  quoteEthMax: typeof quoteEthMaxSend;
  prepareEth: typeof prepareEthSendFromQuote;
  fetchEthNonce: typeof fetchEthNonce;
  broadcastEth: typeof broadcastEthTxOutcome;
  fetchSolBlockhash: typeof fetchSolLatestBlockhash;
  /** Lamports held by an address. */
  fetchSolLamports: (address: string) => Promise<bigint>;
  fetchSolRentMinimum: typeof fetchSolRentExemptMinimum;
  broadcastSol: typeof broadcastSolTxOutcome;
  /** Gas budget from a dry run of the transfer, and the sender's coin total. */
  quoteSuiFee: typeof quoteSuiTransferFee;
  buildSuiTransfer: typeof buildSuiTransferTxBytes;
  broadcastSui: typeof broadcastSuiTxOutcome;
  /** "Check again": the same bytes, where a refusal is never final. */
  rebroadcastBtc: typeof rebroadcastBtcTxOutcome;
  rebroadcastStx: typeof rebroadcastStxTxOutcome;
  rebroadcastEth: typeof rebroadcastEthTxOutcome;
  rebroadcastSol: typeof rebroadcastSolTxOutcome;
  rebroadcastSui: typeof rebroadcastSuiTxOutcome;
}

export const defaultSendNetwork: SendNetwork = {
  fetchBtcUtxos,
  fetchBtcFeeRates,
  btcIndexer: unconfiguredUtxoAssetIndexer,
  broadcastBtc: broadcastBtcTxOutcome,
  quoteStx: quoteStxSend,
  quoteStxMax: quoteStxMaxSend,
  fetchStxNonce: fetchStxAccountNonce,
  broadcastStx: broadcastStxTxOutcome,
  quoteEth: quoteEthSend,
  quoteEthMax: quoteEthMaxSend,
  prepareEth: prepareEthSendFromQuote,
  fetchEthNonce,
  broadcastEth: broadcastEthTxOutcome,
  fetchSolBlockhash: fetchSolLatestBlockhash,
  fetchSolLamports: async (address) => BigInt((await fetchSolBalance(address)).rawBalance),
  fetchSolRentMinimum: fetchSolRentExemptMinimum,
  broadcastSol: broadcastSolTxOutcome,
  quoteSuiFee: quoteSuiTransferFee,
  buildSuiTransfer: buildSuiTransferTxBytes,
  broadcastSui: broadcastSuiTxOutcome,
  rebroadcastBtc: rebroadcastBtcTxOutcome,
  rebroadcastStx: rebroadcastStxTxOutcome,
  rebroadcastEth: rebroadcastEthTxOutcome,
  rebroadcastSol: rebroadcastSolTxOutcome,
  rebroadcastSui: rebroadcastSuiTxOutcome,
};

export interface SendService {
  quote(input: SendQuoteInput): Promise<SendQuoteView>;
  confirm(quoteId: string, options: { acknowledgeHeuristic: boolean }): Promise<SendOutcomeView>;
  rebroadcast(retryId: string): Promise<SendOutcomeView>;
  /** Forget every quote and signed transaction, such as when the wallet locks or changes. */
  clear(): Promise<void>;
}

function requireRecipient(chain: SignerChain, raw: string): string {
  const recipient = raw.trim();
  const validation = validateAddress(chain, recipient);
  if (!validation.valid) {
    throw new Error(validation.error ?? `Invalid ${chain.toUpperCase()} recipient address`);
  }
  return recipient;
}

function requireAmount(text: string, decimals: number, symbol: string): bigint {
  const amount = parseDecimalBaseUnits(text, decimals);
  if (amount === null || amount <= 0n) {
    throw new Error(`Enter a valid positive ${symbol} amount (up to ${decimals} decimal places)`);
  }
  return amount;
}

function btcLabel(sats: bigint): string {
  return `${formatBaseUnitsExact(sats, BTC_DECIMALS)} BTC (${sats.toString()} sats)`;
}

function noticeField(notice: string | null): { notice?: string } {
  return notice === null ? {} : { notice };
}

function solLabel(lamports: bigint): string {
  return `${formatBaseUnitsExact(lamports, SOL_DECIMALS)} SOL`;
}

/**
 * The SOL amount to quote: the requested one, or the max, after the rent
 * rules. Throws a plain message when Solana would refuse the send.
 */
function solAmountFor(params: {
  max: boolean;
  requested: bigint;
  balanceLamports: bigint;
  feeLamports: bigint;
  recipientLamports: bigint;
  rentMinimum: bigint;
  selfTransfer: boolean;
}): bigint {
  const minimum = solLabel(params.rentMinimum);
  let amountLamports = params.requested;
  if (params.max) {
    const max = maxSolSend({
      balanceLamports: params.balanceLamports,
      feeLamports: params.feeLamports,
      rentExemptMinimumLamports: params.rentMinimum,
      recipientFunded: params.recipientLamports > 0n,
    });
    if (max.status === 'insufficient') {
      throw new Error(`Not enough SOL to cover the ${solLabel(params.feeLamports)} network fee.`);
    }
    if (max.status === 'below-minimum') {
      throw new Error(
        `This address holds no SOL yet, so it must receive at least ${minimum}. After the fee only ${solLabel(max.amount)} is left to send.`
      );
    }
    amountLamports = max.amount;
  }
  const problem = solRentProblem({
    balanceLamports: params.balanceLamports,
    amountLamports,
    feeLamports: params.feeLamports,
    recipientLamports: params.recipientLamports,
    rentExemptMinimumLamports: params.rentMinimum,
    selfTransfer: params.selfTransfer,
  });
  if (problem?.kind === 'insufficient') {
    throw new Error(
      `Not enough SOL. This send needs ${solLabel(problem.totalLamports)} including the fee.`
    );
  }
  if (problem?.kind === 'sender-below-rent' && params.selfTransfer) {
    throw new Error(
      `A send to your own address still pays the fee, which would leave ${solLabel(problem.remainingLamports)}, below the ${minimum} Solana keeps in every account.`
    );
  }
  if (problem?.kind === 'sender-below-rent') {
    throw new Error(
      `This would leave ${solLabel(problem.remainingLamports)}, below the ${minimum} Solana keeps in every account. Send less, or use Max to send everything.`
    );
  }
  if (problem?.kind === 'recipient-below-rent') {
    throw new Error(
      `This address holds no SOL yet, so it must receive at least ${minimum}. Send more.`
    );
  }
  return amountLamports;
}

function describeIndexerFailure(err: unknown): never {
  if (err instanceof BtcAssetVerificationError && err.status === 'failed') {
    throw new Error(
      `Bitcoin sends are paused: the Ordinals and Runes check failed, so no coin can be shown to be safe to spend. ${err.message}`
    );
  }
  throw err;
}

export function createSendService(deps: {
  signer: StackrSigner;
  network?: Partial<SendNetwork>;
  /** Session storage, so a "Check again" survives the worker restarting. */
  retryStorage?: ChromeStorageArea;
  now?: () => number;
  makeId?: () => string;
}): SendService {
  const net: SendNetwork = { ...defaultSendNetwork, ...deps.network };
  const now = deps.now ?? (() => Date.now());
  const quotes = new Map<string, QuoteEntry>();
  const memoryRetries = new Map<string, RetryEntry>();
  let seq = 0;
  const makeId =
    deps.makeId ??
    (() => {
      seq += 1;
      return `send-${now()}-${seq}`;
    });

  async function readRetries(): Promise<Record<string, RetryEntry>> {
    if (deps.retryStorage === undefined) return Object.fromEntries(memoryRetries);
    const stored = await deps.retryStorage.get(SEND_RETRY_STORAGE_KEY);
    const parsed = RetryStoreSchema.safeParse(stored[SEND_RETRY_STORAGE_KEY] ?? {});
    return parsed.success ? parsed.data : {};
  }

  function isFresh(entry: RetryEntry): boolean {
    const age = now() - entry.createdAt;
    return age >= 0 && age <= SEND_RETRY_TTL_MS;
  }

  async function writeRetry(id: string, entry: RetryEntry | null): Promise<void> {
    if (deps.retryStorage === undefined) {
      if (entry === null) memoryRetries.delete(id);
      else memoryRetries.set(id, entry);
      return;
    }
    const current = await readRetries();
    const { [id]: _previous, ...rest } = current;
    await deps.retryStorage.set({
      [SEND_RETRY_STORAGE_KEY]: entry === null ? rest : { ...rest, [id]: entry },
    });
  }

  async function toOutcomeView(
    outcome: BroadcastOutcome<RetryEntry['signed']>,
    retry: RetryEntry,
    retryId: string
  ): Promise<SendOutcomeView> {
    if (outcome.status === 'accepted') {
      await writeRetry(retryId, null);
      return {
        status: 'accepted',
        chain: retry.chain,
        txid: outcome.txid,
        feeLabel: retry.feeLabel,
      };
    }
    if (outcome.status === 'rejected') {
      await writeRetry(retryId, null);
      return { status: 'rejected', chain: retry.chain, reason: outcome.reason };
    }
    await writeRetry(retryId, retry);
    return { status: 'uncertain', chain: retry.chain, reason: outcome.reason, retryId };
  }

  async function broadcastRetry(
    retry: RetryEntry
  ): Promise<RebroadcastOutcome<RetryEntry['signed']>> {
    switch (retry.chain) {
      case 'btc':
        return net.rebroadcastBtc(retry.signed);
      case 'stx':
        return net.rebroadcastStx(retry.signed);
      case 'eth':
        return net.rebroadcastEth(retry.signed);
      case 'sol':
        return net.rebroadcastSol(retry.signed);
      case 'sui':
        return net.rebroadcastSui(retry.signed);
    }
  }

  async function quoteFor(
    input: SendQuoteInput
  ): Promise<{ stored: StoredQuote; view: Omit<SendQuoteView, 'quoteId'> }> {
    switch (input.chain) {
      case 'btc': {
        const recipient = requireRecipient('btc', input.recipient);
        const amountSats =
          input.max === true ? 0n : requireAmount(input.amountText, BTC_DECIMALS, 'BTC');
        const feeTier = input.feeTier ?? 'medium';
        const sender = await deps.signer.getAccount('btc', 0);
        const [utxos, rates, indexResult] = await Promise.all([
          net.fetchBtcUtxos(sender.address),
          net.fetchBtcFeeRates(),
          net.btcIndexer.fetchAddressUtxoAssets(sender.address),
        ]);
        let quote: BtcSendQuote;
        try {
          quote =
            input.max === true
              ? quoteBtcMaxSend({
                  utxos,
                  indexResult,
                  recipient,
                  feeRateSatPerVbyte: rates[feeTier],
                })
              : quoteBtcSend({
                  utxos,
                  indexResult,
                  recipient,
                  amountSats,
                  feeRateSatPerVbyte: rates[feeTier],
                });
        } catch (err) {
          describeIndexerFailure(err);
        }
        return {
          stored: { chain: 'btc', quote },
          view: {
            chain: 'btc',
            recipient: quote.recipient,
            amountText: formatBaseUnitsExact(quote.amountSats, BTC_DECIMALS),
            amountLabel: btcLabel(quote.amountSats),
            feeLabel: btcLabel(quote.feeSats),
            details: [
              { label: 'Fee rate', value: `${quote.feeRateSatPerVbyte} sat/vB (${feeTier})` },
              {
                label: 'Inputs',
                value: `${quote.inputCount} coin${quote.inputCount === 1 ? '' : 's'}`,
              },
              { label: 'Change', value: btcLabel(quote.changeSats) },
            ],
            totalLabel: btcLabel(quote.totalDebitSats),
            protectionNotice: quote.protectionNotice,
            requiresAcknowledgement: quote.protectionIsHeuristic,
          },
        };
      }
      case 'stx': {
        const recipient = requireRecipient('stx', input.recipient);
        const memo = input.memo?.trim() ?? '';
        if (new TextEncoder().encode(memo).length > STX_MAX_MEMO_BYTES) {
          throw new Error(`STX memo must be ${STX_MAX_MEMO_BYTES} bytes or fewer`);
        }
        const quote =
          input.max === true
            ? await net.quoteStxMax({ address: (await deps.signer.getAccount('stx', 0)).address })
            : await net.quoteStx({
                amountMicroStx: requireAmount(input.amountText, STX_DECIMALS, 'STX'),
              });
        const details = memo.length > 0 ? [{ label: 'Memo', value: memo }] : [];
        return {
          stored: { chain: 'stx', quote, recipient, memo },
          view: {
            chain: 'stx',
            recipient,
            amountText: formatBaseUnitsExact(quote.amountMicroStx, STX_DECIMALS),
            amountLabel: `${formatBaseUnitsExact(quote.amountMicroStx, STX_DECIMALS)} STX`,
            feeLabel: `${formatBaseUnitsExact(quote.feeMicroStx, STX_DECIMALS)} STX`,
            details,
            totalLabel: `${formatBaseUnitsExact(quote.totalDebitMicroStx, STX_DECIMALS)} STX`,
            protectionNotice: null,
            requiresAcknowledgement: false,
          },
        };
      }
      case 'eth': {
        const recipient = requireRecipient('eth', input.recipient);
        const amountWei =
          input.max === true ? 0n : requireAmount(input.amountText, ETH_DECIMALS, 'ETH');
        const sender = await deps.signer.getAccount('eth', 0);
        const quote =
          input.max === true
            ? await net.quoteEthMax({ from: sender.address, to: recipient })
            : await net.quoteEth({ from: sender.address, to: recipient, amountWei });
        return {
          stored: { chain: 'eth', quote },
          view: {
            chain: 'eth',
            recipient,
            amountText: formatBaseUnitsExact(quote.amountWei, ETH_DECIMALS),
            ...(input.max === true ? { maxNote: ETH_MAX_SEND_NOTE } : {}),
            amountLabel: `${formatBaseUnitsExact(quote.amountWei, ETH_DECIMALS)} ETH`,
            feeLabel: `about ${formatBaseUnitsExact(quote.estimatedFeeWei, ETH_DECIMALS)} ETH`,
            details: [
              {
                label: 'Max fee',
                value: `${formatBaseUnitsExact(quote.maxFeeWei, ETH_DECIMALS)} ETH`,
              },
              { label: 'Gas limit', value: quote.gasLimit.toString() },
            ],
            totalLabel: `at most ${formatBaseUnitsExact(quote.totalMaxDebitWei, ETH_DECIMALS)} ETH`,
            protectionNotice: null,
            requiresAcknowledgement: false,
          },
        };
      }
      case 'sol': {
        const recipient = requireRecipient('sol', input.recipient);
        const requested =
          input.max === true ? 0n : requireAmount(input.amountText, SOL_DECIMALS, 'SOL');
        // One signature, no priority fee: the base fee is exactly what is paid.
        const feeLamports = SOL_BASE_FEE_LAMPORTS;
        const sender = await deps.signer.getAccount('sol', 0);
        const [balanceLamports, recipientLamports, rentMinimum] = await Promise.all([
          net.fetchSolLamports(sender.address),
          net.fetchSolLamports(recipient),
          net.fetchSolRentMinimum(),
        ]);
        // A send to the sender's own address only spends the fee.
        const selfTransfer = recipient === sender.address;
        const amountLamports = solAmountFor({
          max: input.max === true,
          requested,
          balanceLamports,
          feeLamports,
          recipientLamports,
          rentMinimum,
          selfTransfer,
        });
        return {
          stored: { chain: 'sol', recipient, amountLamports, feeLamports },
          view: {
            chain: 'sol',
            recipient,
            amountText: formatBaseUnitsExact(amountLamports, SOL_DECIMALS),
            ...(input.max === true && !selfTransfer ? { maxNote: SOL_MAX_SEND_NOTE } : {}),
            ...noticeField(
              solEmptiesAccountNotice({
                balanceLamports,
                amountLamports,
                feeLamports,
                selfTransfer,
              })
            ),
            amountLabel: `${formatBaseUnitsExact(amountLamports, SOL_DECIMALS)} SOL`,
            feeLabel: `${formatBaseUnitsExact(feeLamports, SOL_DECIMALS)} SOL`,
            details: [],
            totalLabel: `${formatBaseUnitsExact(amountLamports + feeLamports, SOL_DECIMALS)} SOL`,
            protectionNotice: null,
            requiresAcknowledgement: false,
          },
        };
      }
      case 'sui': {
        const recipient = requireRecipient('sui', input.recipient);
        const requested =
          input.max === true ? 0n : requireAmount(input.amountText, SUI_DECIMALS, 'SUI');
        const sender = await deps.signer.getAccount('sui', 0);
        const { fee, totalMist } = await net.quoteSuiFee({
          sender: sender.address,
          recipient,
          amountMist: input.max === true ? 'max' : requested,
        });
        let amountMist = requested;
        if (input.max === true) {
          const max = maxSuiSend({ totalMist, gasBudgetMist: fee.gasBudgetMist });
          if (max.status !== 'ok') {
            throw new Error(
              `Not enough SUI to cover the ${formatBaseUnitsExact(fee.gasBudgetMist, SUI_DECIMALS)} SUI gas budget.`
            );
          }
          amountMist = max.amount;
        }
        return {
          stored: { chain: 'sui', recipient, amountMist, fee },
          view: {
            chain: 'sui',
            recipient,
            amountText: formatBaseUnitsExact(amountMist, SUI_DECIMALS),
            ...(input.max === true ? { maxNote: SUI_MAX_SEND_NOTE } : {}),
            amountLabel: `${formatBaseUnitsExact(amountMist, SUI_DECIMALS)} SUI`,
            feeLabel: `about ${formatBaseUnitsExact(fee.estimatedFeeMist, SUI_DECIMALS)} SUI`,
            details: [
              {
                label: 'Max fee (gas budget)',
                value: `${formatBaseUnitsExact(fee.gasBudgetMist, SUI_DECIMALS)} SUI`,
              },
            ],
            totalLabel: `at most ${formatBaseUnitsExact(amountMist + fee.gasBudgetMist, SUI_DECIMALS)} SUI`,
            protectionNotice: null,
            requiresAcknowledgement: false,
          },
        };
      }
    }
  }

  async function signAndBroadcast(
    stored: StoredQuote,
    acknowledgeHeuristic: boolean
  ): Promise<{ retry: RetryEntry; outcome: BroadcastOutcome<RetryEntry['signed']> }> {
    switch (stored.chain) {
      case 'btc': {
        const sender = await deps.signer.getAccount('btc', 0);
        const [utxos, indexResult] = await Promise.all([
          net.fetchBtcUtxos(sender.address),
          net.btcIndexer.fetchAddressUtxoAssets(sender.address),
        ]);
        let plan: ReturnType<typeof planBtcSendFromQuote>;
        try {
          plan = planBtcSendFromQuote({
            quote: stored.quote,
            utxos,
            indexResult,
            heuristicAcknowledged: acknowledgeHeuristic,
          });
        } catch (err) {
          describeIndexerFailure(err);
        }
        const { psbtBase64 } = buildUnsignedBtcPsbt({
          inputs: plan.inputs.map((utxo) => ({
            txid: utxo.txid,
            vout: utxo.vout,
            valueSats: utxo.valueSats,
          })),
          senderXOnlyPublicKeyHex: sender.publicKey,
          recipientAddress: plan.recipient,
          amountSats: plan.amountSats,
          changeAddress: sender.address,
          changeSats: plan.changeSats,
          maxFeeSats: plan.maxFeeSats,
        });
        const signed = await deps.signer.signTransaction('btc', 0, { psbtBase64 });
        if (signed.kind !== 'transaction' || signed.encoding !== 'hex') {
          throw new Error('BTC transaction could not be finalized for broadcast');
        }
        const retry: RetryEntry = {
          chain: 'btc',
          createdAt: now(),
          signed: signed.signedTransaction,
          feeLabel: btcLabel(plan.feeSats),
        };
        return { retry, outcome: await net.broadcastBtc(signed.signedTransaction) };
      }
      case 'stx': {
        const sender = await deps.signer.getAccount('stx', 0);
        const nonce = await net.fetchStxNonce(sender.address);
        const { transactionHex } = await buildUnsignedStxTransfer({
          senderPublicKeyHex: sender.publicKey,
          recipientAddress: stored.recipient,
          amountMicroStx: stored.quote.amountMicroStx,
          feeMicroStx: stored.quote.feeMicroStx,
          maxFeeMicroStx: stored.quote.feeMicroStx,
          nonce,
          memo: stored.memo.length > 0 ? stored.memo : undefined,
        });
        const signed = await deps.signer.signTransaction('stx', 0, { transactionHex });
        if (signed.kind !== 'transaction' || signed.encoding !== 'hex') {
          throw new Error('STX transaction signing returned unexpected encoding');
        }
        const retry: RetryEntry = {
          chain: 'stx',
          createdAt: now(),
          signed: signed.signedTransaction,
          feeLabel: `${formatBaseUnitsExact(stored.quote.feeMicroStx, STX_DECIMALS)} STX`,
        };
        return { retry, outcome: await net.broadcastStx(signed.signedTransaction) };
      }
      case 'eth': {
        const { quote } = stored;
        const fee = await net.prepareEth(quote);
        const nonce = await net.fetchEthNonce(quote.from);
        const unsigned = buildUnsignedEthTransfer({
          chainId: fee.chainId,
          nonce,
          recipientAddress: quote.to,
          amountWei: quote.amountWei,
          gasLimit: fee.gasLimit,
          maxFeePerGasWei: fee.maxFeePerGasWei,
          maxPriorityFeePerGasWei: fee.maxPriorityFeePerGasWei,
        });
        const signed = await deps.signer.signTransaction('eth', 0, unsigned.payload);
        if (signed.kind !== 'transaction' || signed.encoding !== 'hex') {
          throw new Error('ETH transaction signing returned unexpected encoding');
        }
        const retry: RetryEntry = {
          chain: 'eth',
          createdAt: now(),
          signed: signed.signedTransaction,
          feeLabel: `at most ${formatBaseUnitsExact(unsigned.maxFeeWei, ETH_DECIMALS)} ETH`,
        };
        return { retry, outcome: await net.broadcastEth(signed.signedTransaction) };
      }
      case 'sol': {
        const sender = await deps.signer.getAccount('sol', 0);
        const { blockhash } = await net.fetchSolBlockhash();
        const { messageBase64 } = buildUnsignedSolTransfer({
          senderAddress: sender.address,
          recipientAddress: stored.recipient,
          amountLamports: stored.amountLamports,
          recentBlockhash: blockhash,
        });
        const signed = await deps.signer.signTransaction('sol', 0, {
          messageBase64,
          serializeTransaction: true,
        });
        if (signed.kind !== 'transaction' || signed.encoding !== 'base64') {
          throw new Error('SOL transaction signing returned unexpected encoding');
        }
        const retry: RetryEntry = {
          chain: 'sol',
          createdAt: now(),
          signed: signed.signedTransaction,
          feeLabel: `${formatBaseUnitsExact(stored.feeLamports, SOL_DECIMALS)} SOL`,
        };
        return { retry, outcome: await net.broadcastSol(signed.signedTransaction) };
      }
      case 'sui': {
        const sender = await deps.signer.getAccount('sui', 0);
        const { txBytesBase64 } = await net.buildSuiTransfer({
          sender: sender.address,
          recipient: stored.recipient,
          amountMist: stored.amountMist,
          gasBudgetMist: stored.fee.gasBudgetMist,
          gasPriceMist: stored.fee.referenceGasPriceMist,
        });
        const signed = await deps.signer.signTransaction('sui', 0, { txBytesBase64 });
        if (signed.kind !== 'signature' || signed.encoding !== 'sui-base64') {
          throw new Error('SUI transaction signing returned unexpected encoding');
        }
        const suiSigned = { txBytesBase64, signatureBase64: signed.signature };
        const retry: RetryEntry = {
          chain: 'sui',
          createdAt: now(),
          signed: suiSigned,
          feeLabel: `at most ${formatBaseUnitsExact(stored.fee.gasBudgetMist, SUI_DECIMALS)} SUI`,
        };
        return { retry, outcome: await net.broadcastSui(suiSigned) };
      }
    }
  }

  return {
    async quote(input) {
      const { stored, view } = await quoteFor(input);
      const quoteId = makeId();
      quotes.set(quoteId, { stored, createdAt: now() });
      return { ...view, quoteId };
    },

    async confirm(quoteId, { acknowledgeHeuristic }) {
      const entry = quotes.get(quoteId);
      // One quote signs at most once, so a second click cannot send twice.
      quotes.delete(quoteId);
      if (entry === undefined) {
        throw new Error('This send was already submitted or has expired. Review it again.');
      }
      if (now() - entry.createdAt > SEND_QUOTE_TTL_MS) {
        throw new Error('This fee quote has expired. Review the send again for a fresh fee.');
      }
      const { retry, outcome } = await signAndBroadcast(entry.stored, acknowledgeHeuristic);
      return toOutcomeView(outcome, retry, makeId());
    },

    async rebroadcast(retryId) {
      const retries = await readRetries();
      const retry = retries[retryId];
      if (retry === undefined || !isFresh(retry)) {
        if (retry !== undefined) await writeRetry(retryId, null);
        throw new Error('There is no signed transaction to check again. Look for it in Activity.');
      }
      return toOutcomeView(await broadcastRetry(retry), retry, retryId);
    },

    async clear() {
      quotes.clear();
      memoryRetries.clear();
      await deps.retryStorage?.remove(SEND_RETRY_STORAGE_KEY);
    },
  };
}
