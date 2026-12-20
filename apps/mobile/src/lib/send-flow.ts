import {
  formatBaseUnitsShort,
  isSendChain,
  parseDecimalToBaseUnits,
  SEND_CHAIN_DECIMALS,
  SEND_CHAINS,
  validateSendInput,
  type FeeTier,
  type SendChain,
} from '@stackr/features';
import { validateAddress } from '@stackr/models';
import {
  assertStxTransferFee,
  broadcastBtcTxOutcome,
  broadcastEthTxOutcome,
  broadcastSolTxOutcome,
  broadcastStxTxOutcome,
  broadcastSuiTxOutcome,
  btcRecipientDustLimitSats,
  buildSuiTransferTxBytes,
  cachedSolRentExemptMinimum,
  classifyBtcUtxos,
  classifyBtcUtxosForSend,
  createOrdUtxoAssetIndexer,
  ETH_MAX_SEND_NOTE,
  fetchBtcFeeRates,
  fetchBtcUtxos,
  fetchEthNonce,
  fetchSolBalance,
  fetchSolLatestBlockhash,
  fetchSolRentExemptMinimum,
  fetchStxAccountNonce,
  formatOutpoint,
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
  REBROADCAST_CHECK_ACTIVITY,
  rebroadcastBtcTxOutcome,
  rebroadcastEthTxOutcome,
  rebroadcastSolTxOutcome,
  rebroadcastStxTxOutcome,
  rebroadcastSuiTxOutcome,
  selectProtectedCoinTransferUtxos,
  SOL_BASE_FEE_LAMPORTS,
  SOL_MAX_SEND_NOTE,
  SOL_RENT_EXEMPT_FALLBACK_LAMPORTS,
  solEmptiesAccountNotice,
  solRentProblem,
  SUI_MAX_SEND_NOTE,
  unconfiguredUtxoAssetIndexer,
  type BroadcastOutcome,
  type BtcProtectionMode,
  type BtcSendQuote,
  type BtcUtxo,
  type BtcUtxoAssetIndexer,
  type ClassifiedBtcUtxos,
  type EthSendQuote,
  type StxSendQuote,
  type SuiFeeEstimate,
} from '@stackr/services';
import {
  buildUnsignedBtcPsbt,
  buildUnsignedEthTransfer,
  buildUnsignedSolTransfer,
  buildUnsignedStxTransfer,
} from '@stackr/signer';

import type { LocalAddresses } from './accounts';
import type { Signer } from './contracts/signer';

/**
 * Resolve the mobile Bitcoin asset indexer. Uses a self-hosted `ord` endpoint
 * when `EXPO_PUBLIC_ORD_API_URL` is set; otherwise returns the unconfigured
 * adapter, and sends fall back to the size rule (see `BtcProtectionMode`).
 */
export function resolveMobileBtcAssetIndexer(): BtcUtxoAssetIndexer {
  const ordUrl = process.env.EXPO_PUBLIC_ORD_API_URL?.trim() ?? '';
  if (ordUrl !== '') {
    return createOrdUtxoAssetIndexer({ baseUrl: ordUrl });
  }
  return unconfiguredUtxoAssetIndexer;
}

export type InspectedBtcCoins = ClassifiedBtcUtxos & { protectionMode: BtcProtectionMode };

export async function inspectBtcCoins(params: {
  address: string;
  indexer?: BtcUtxoAssetIndexer;
  unprotectedAssetIds?: ReadonlySet<string>;
}): Promise<InspectedBtcCoins> {
  const indexer = params.indexer ?? resolveMobileBtcAssetIndexer();
  const [utxos, indexResult] = await Promise.all([
    fetchBtcUtxos(params.address),
    indexer.fetchAddressUtxoAssets(params.address),
  ]);
  return classifyBtcUtxosForSend({
    utxos,
    indexResult,
    unprotectedAssetIds: params.unprotectedAssetIds,
  });
}

export {
  ETH_MAX_SEND_NOTE,
  SEND_CHAINS,
  SOL_MAX_SEND_NOTE,
  SUI_MAX_SEND_NOTE,
  formatBaseUnitsShort,
  isSendChain,
  parseDecimalToBaseUnits,
  validateSendInput,
};
export type { FeeTier, SendChain };

/**
 * Whether a balance row offers Send. The send flow signs with this device's
 * keys, so the row must be on a chain the flow supports and show the local
 * signer's own address for that chain. A row showing another account, such
 * as a Privy embedded wallet, keeps Receive but gets no Send.
 */
export function canSendFromRow(
  row: { chain: string; address: string },
  localAddresses: LocalAddresses
): boolean {
  if (!isSendChain(row.chain)) return false;
  const local = localAddresses[row.chain] ?? null;
  if (local === null) return false;
  // ETH and SUI addresses are hex, where letter case carries no meaning.
  return row.chain === 'eth' || row.chain === 'sui'
    ? local.toLowerCase() === row.address.toLowerCase()
    : local === row.address;
}

/** Stacks memos are a fixed 34-byte field, so the limit is in UTF-8 bytes, not characters. */
export const STX_MEMO_MAX_BYTES = 34;

/** Rent-exempt minimum for a plain Solana account (0 data bytes) at the default rent. */
export const SOL_RENT_EXEMPT_MIN_LAMPORTS = SOL_RENT_EXEMPT_FALLBACK_LAMPORTS;

export function stxMemoError(memo: string): string | null {
  const bytes = new TextEncoder().encode(memo).length;
  if (bytes <= STX_MEMO_MAX_BYTES) return null;
  return `Memo is ${bytes} bytes. The limit is ${STX_MEMO_MAX_BYTES} bytes, and some characters use more than one.`;
}

/** The amount a quote will sign, in base units. */
export function quoteAmountBaseUnits(quote: SendQuote): bigint {
  switch (quote.chain) {
    case 'btc':
      return quote.quote.amountSats;
    case 'stx':
      return quote.quote.amountMicroStx;
    case 'eth':
      return quote.quote.amountWei;
    case 'sol':
      return quote.amountLamports;
    case 'sui':
      return quote.amountMist;
  }
}

/** The quoted amount as exact decimal text, for filling the amount field after Max. */
export function quoteAmountText(quote: SendQuote): string {
  return formatBaseUnitsShort(quoteAmountBaseUnits(quote), SEND_CHAIN_DECIMALS[quote.chain]);
}

/** Checks that need only the form, run before any network call. */
export function preQuoteError(params: {
  chain: SendChain;
  recipient: string;
  baseUnits: bigint;
  memo: string;
}): string | null {
  if (params.chain === 'btc') {
    const dust = btcRecipientDustLimitSats(params.recipient);
    if (params.baseUnits < dust) {
      return `Send at least ${dust.toString()} sats (${formatBaseUnitsShort(dust, 8)} BTC) to this address type.`;
    }
  }
  if (params.chain === 'stx') return stxMemoError(params.memo);
  return null;
}

/** Identifies one payment, so an uncertain broadcast blocks sending it again. */
export function paymentKey(chain: SendChain, recipient: string, baseUnits: bigint): string {
  const normalized = chain === 'eth' || chain === 'sui' ? recipient.toLowerCase() : recipient;
  return `${chain}:${normalized.trim()}:${baseUnits.toString()}`;
}

/** The payment key for exactly what a quote will sign, not what the form shows now. */
export function quotePaymentKey(quote: SendQuote): string {
  switch (quote.chain) {
    case 'btc':
      return paymentKey('btc', quote.quote.recipient, quote.quote.amountSats);
    case 'stx':
      return paymentKey('stx', quote.recipient, quote.quote.amountMicroStx);
    case 'eth':
      return paymentKey('eth', quote.quote.to, quote.quote.amountWei);
    case 'sol':
      return paymentKey('sol', quote.recipient, quote.amountLamports);
    case 'sui':
      return paymentKey('sui', quote.recipient, quote.amountMist);
  }
}

/** Coins a BTC send would spend that carry an inscription or rune the user unprotected. */
export interface UnprotectedSpend {
  outpoint: string;
  assets: { id: string; label: string }[];
}

export type SendQuote = SendQuoteByChain & {
  /** Set on a max send: what the review explains about the amount. */
  maxNote?: string;
  /** A one-line notice the review shows on its own, such as a SOL send that empties the account. */
  notice?: string;
};

type SendQuoteByChain =
  | { chain: 'btc'; quote: BtcSendQuote; unprotectedSpends: UnprotectedSpend[] }
  | { chain: 'stx'; recipient: string; memo?: string; quote: StxSendQuote }
  | { chain: 'eth'; quote: EthSendQuote }
  | {
      chain: 'sol';
      recipient: string;
      amountLamports: bigint;
      feeLamports: bigint;
      totalDebitLamports: bigint;
    }
  | {
      chain: 'sui';
      recipient: string;
      amountMist: bigint;
      fee: SuiFeeEstimate;
      totalMaxDebitMist: bigint;
    };

export interface ReviewRow {
  label: string;
  value: string;
}

function btc(sats: bigint): string {
  return `${formatBaseUnitsShort(sats, 8)} BTC`;
}

function eth(wei: bigint): string {
  return `${formatBaseUnitsShort(wei, 18)} ETH`;
}

/** What the review step shows, in order, before hold-to-send is enabled. */
export function describeSendQuote(quote: SendQuote): ReviewRow[] {
  const rows = describeChainQuote(quote);
  return quote.maxNote === undefined
    ? rows
    : [...rows, { label: 'Max send', value: quote.maxNote }];
}

function describeChainQuote(quote: SendQuote): ReviewRow[] {
  switch (quote.chain) {
    case 'btc': {
      const q = quote.quote;
      return [
        { label: 'Amount', value: btc(q.amountSats) },
        { label: 'To', value: q.recipient },
        { label: 'Network fee', value: `${btc(q.feeSats)} (${q.feeSats.toString()} sats)` },
        { label: 'Fee rate', value: `${q.feeRateSatPerVbyte} sat/vB` },
        { label: 'Coins spent', value: String(q.inputCount) },
        { label: 'Change back to you', value: btc(q.changeSats) },
        { label: 'Total from wallet', value: btc(q.totalDebitSats) },
      ];
    }
    case 'stx': {
      const q = quote.quote;
      const rows: ReviewRow[] = [
        { label: 'Amount', value: `${formatBaseUnitsShort(q.amountMicroStx, 6)} STX` },
        { label: 'To', value: quote.recipient },
      ];
      if (quote.memo !== undefined) rows.push({ label: 'Memo', value: quote.memo });
      rows.push(
        { label: 'Network fee', value: `${formatBaseUnitsShort(q.feeMicroStx, 6)} STX` },
        {
          label: 'Total from wallet',
          value: `${formatBaseUnitsShort(q.totalDebitMicroStx, 6)} STX`,
        }
      );
      return rows;
    }
    case 'eth': {
      const q = quote.quote;
      return [
        { label: 'Amount', value: eth(q.amountWei) },
        { label: 'To', value: q.to },
        { label: 'Likely fee', value: eth(q.estimatedFeeWei) },
        { label: 'Most the fee can be', value: eth(q.maxFeeWei) },
        {
          label: 'Gas',
          value: `${q.gasLimit.toString()} at up to ${formatBaseUnitsShort(q.maxFeePerGasWei, 9)} gwei`,
        },
        { label: 'Most from wallet', value: eth(q.totalMaxDebitWei) },
      ];
    }
    case 'sol':
      return [
        { label: 'Amount', value: `${formatBaseUnitsShort(quote.amountLamports, 9)} SOL` },
        { label: 'To', value: quote.recipient },
        { label: 'Network fee', value: `${formatBaseUnitsShort(quote.feeLamports, 9)} SOL` },
        {
          label: 'Total from wallet',
          value: `${formatBaseUnitsShort(quote.totalDebitLamports, 9)} SOL`,
        },
      ];
    case 'sui':
      return [
        { label: 'Amount', value: `${formatBaseUnitsShort(quote.amountMist, 9)} SUI` },
        { label: 'To', value: quote.recipient },
        {
          label: 'Likely fee',
          value: `${formatBaseUnitsShort(quote.fee.estimatedFeeMist, 9)} SUI`,
        },
        {
          label: 'Most the fee can be',
          value: `${formatBaseUnitsShort(quote.fee.gasBudgetMist, 9)} SUI`,
        },
        {
          label: 'Most from wallet',
          value: `${formatBaseUnitsShort(quote.totalMaxDebitMist, 9)} SUI`,
        },
      ];
  }
}

function feeDisplayFor(quote: SendQuote): string {
  switch (quote.chain) {
    case 'btc':
      return `${btc(quote.quote.feeSats)} (${quote.quote.feeRateSatPerVbyte} sat/vB)`;
    case 'stx':
      return `${formatBaseUnitsShort(quote.quote.feeMicroStx, 6)} STX`;
    case 'eth':
      return `${eth(quote.quote.estimatedFeeWei)} (max ${eth(quote.quote.maxFeeWei)})`;
    case 'sol':
      return `${formatBaseUnitsShort(quote.feeLamports, 9)} SOL`;
    case 'sui':
      return `~${formatBaseUnitsShort(quote.fee.estimatedFeeMist, 9)} SUI`;
  }
}

function unprotectedSpendsFor(
  inputs: readonly BtcUtxo[],
  byOutpoint: ReadonlyMap<string, readonly { id: string; label: string }[]>
): UnprotectedSpend[] {
  const spends: UnprotectedSpend[] = [];
  for (const input of inputs) {
    const outpoint = formatOutpoint(input.txid, input.vout);
    const assets = byOutpoint.get(outpoint) ?? [];
    if (assets.length > 0) {
      spends.push({ outpoint, assets: assets.map(({ id, label }) => ({ id, label })) });
    }
  }
  return spends;
}

export interface QuoteSendParams {
  signer: Signer;
  chain: SendChain;
  recipient: string;
  baseUnits: bigint;
  feeTier: FeeTier;
  memo?: string;
  indexer?: BtcUtxoAssetIndexer;
  unprotectedAssetIds?: ReadonlySet<string>;
  /**
   * Send the largest amount that leaves exactly the fee. `baseUnits` is
   * ignored: the quote computes the amount from the balance and its own fee,
   * and the review and signing use that quoted amount.
   */
  max?: boolean;
}

function sol(lamports: bigint): string {
  return `${formatBaseUnitsShort(lamports, 9)} SOL`;
}

async function quoteSol(params: QuoteSendParams): Promise<SendQuote> {
  const account = await params.signer.getAccount('sol', 0);
  const [sender, recipient, rentMinimum] = await Promise.all([
    fetchSolBalance(account.address),
    fetchSolBalance(params.recipient),
    fetchSolRentExemptMinimum(),
  ]);
  const balance = BigInt(sender.rawBalance);
  const recipientLamports = BigInt(recipient.rawBalance);
  const minimum = sol(rentMinimum);
  // A send to the sender's own address only spends the fee.
  const selfTransfer = params.recipient === account.address;

  let amountLamports = params.baseUnits;
  if (params.max === true) {
    const max = maxSolSend({
      balanceLamports: balance,
      feeLamports: SOL_BASE_FEE_LAMPORTS,
      rentExemptMinimumLamports: rentMinimum,
      recipientFunded: recipientLamports > 0n,
    });
    if (max.status === 'insufficient') {
      throw new Error(`Not enough SOL to cover the ${sol(SOL_BASE_FEE_LAMPORTS)} network fee.`);
    }
    if (max.status === 'below-minimum') {
      throw new Error(
        `This address holds no SOL yet, so it must receive at least ${minimum}. After the fee only ${sol(max.amount)} is left to send.`
      );
    }
    amountLamports = max.amount;
  }

  const problem = solRentProblem({
    balanceLamports: balance,
    amountLamports,
    feeLamports: SOL_BASE_FEE_LAMPORTS,
    recipientLamports,
    rentExemptMinimumLamports: rentMinimum,
    selfTransfer,
  });
  if (problem?.kind === 'insufficient') {
    throw new Error(
      `Not enough SOL. This send needs ${sol(problem.totalLamports)} including the fee.`
    );
  }
  if (problem?.kind === 'sender-below-rent' && selfTransfer) {
    throw new Error(
      `A send to your own address still pays the fee, which would leave ${sol(problem.remainingLamports)}, below the ${minimum} Solana keeps in every account.`
    );
  }
  if (problem?.kind === 'sender-below-rent') {
    throw new Error(
      `This would leave ${sol(problem.remainingLamports)}, below the ${minimum} Solana keeps in every account. Send less, or use Max to send everything.`
    );
  }
  if (problem?.kind === 'recipient-below-rent') {
    throw new Error(
      `This address holds no SOL yet, so it must receive at least ${minimum}. Send more.`
    );
  }
  return {
    chain: 'sol',
    recipient: params.recipient,
    amountLamports,
    feeLamports: SOL_BASE_FEE_LAMPORTS,
    totalDebitLamports: amountLamports + SOL_BASE_FEE_LAMPORTS,
    ...(params.max === true && !selfTransfer ? { maxNote: SOL_MAX_SEND_NOTE } : {}),
    ...noticeField(
      solEmptiesAccountNotice({
        balanceLamports: balance,
        amountLamports,
        feeLamports: SOL_BASE_FEE_LAMPORTS,
        selfTransfer,
      })
    ),
  };
}

function noticeField(notice: string | null): { notice?: string } {
  return notice === null ? {} : { notice };
}

async function quoteSui(params: QuoteSendParams): Promise<SendQuote> {
  const account = await params.signer.getAccount('sui', 0);
  const { fee, totalMist } = await quoteSuiTransferFee({
    sender: account.address,
    recipient: params.recipient,
    amountMist: params.max === true ? 'max' : params.baseUnits,
  });
  let amountMist = params.baseUnits;
  if (params.max === true) {
    const max = maxSuiSend({ totalMist, gasBudgetMist: fee.gasBudgetMist });
    if (max.status !== 'ok') {
      throw new Error(
        `Not enough SUI to cover the ${formatBaseUnitsShort(fee.gasBudgetMist, 9)} SUI gas budget.`
      );
    }
    amountMist = max.amount;
  }
  return {
    chain: 'sui',
    recipient: params.recipient,
    amountMist,
    fee,
    totalMaxDebitMist: amountMist + fee.gasBudgetMist,
    ...(params.max === true ? { maxNote: SUI_MAX_SEND_NOTE } : {}),
  };
}

function preQuoteCheck(params: QuoteSendParams): string | null {
  // A max send has no amount yet; its quote applies the dust and fee checks.
  if (params.max === true) {
    return params.chain === 'stx' ? stxMemoError(params.memo ?? '') : null;
  }
  return preQuoteError({
    chain: params.chain,
    recipient: params.recipient,
    baseUnits: params.baseUnits,
    memo: params.memo ?? '',
  });
}

/**
 * Step one of a send: read fees and coins and return everything the review
 * step shows. Nothing is signed. Throws with a plain message when the send
 * cannot go ahead (dust, fee caps, balance, rent).
 */
export async function quoteSend(params: QuoteSendParams): Promise<SendQuote> {
  const early = preQuoteCheck(params);
  if (early !== null) throw new Error(early);

  switch (params.chain) {
    case 'btc': {
      const account = await params.signer.getAccount('btc', 0);
      const indexer = params.indexer ?? resolveMobileBtcAssetIndexer();
      const [utxos, rates, indexResult] = await Promise.all([
        fetchBtcUtxos(account.address),
        fetchBtcFeeRates(),
        indexer.fetchAddressUtxoAssets(account.address),
      ]);
      const quote =
        params.max === true
          ? quoteBtcMaxSend({
              utxos,
              indexResult,
              recipient: params.recipient,
              feeRateSatPerVbyte: rates[params.feeTier],
              unprotectedAssetIds: params.unprotectedAssetIds,
            })
          : quoteBtcSend({
              utxos,
              indexResult,
              recipient: params.recipient,
              amountSats: params.baseUnits,
              feeRateSatPerVbyte: rates[params.feeTier],
              unprotectedAssetIds: params.unprotectedAssetIds,
            });
      const unprotectedSpends =
        indexResult.status === 'verified'
          ? unprotectedSpendsFor(quote.inputs, indexResult.byOutpoint)
          : [];
      return { chain: 'btc', quote, unprotectedSpends };
    }
    case 'stx': {
      const quote =
        params.max === true
          ? await quoteStxMaxSend({ address: (await params.signer.getAccount('stx', 0)).address })
          : await quoteStxSend({ amountMicroStx: params.baseUnits });
      const memo = params.memo?.trim() ?? '';
      return {
        chain: 'stx',
        recipient: params.recipient,
        ...(memo === '' ? {} : { memo }),
        quote,
      };
    }
    case 'eth': {
      const account = await params.signer.getAccount('eth', 0);
      if (params.max === true) {
        const quote = await quoteEthMaxSend({ from: account.address, to: params.recipient });
        return { chain: 'eth', quote, maxNote: ETH_MAX_SEND_NOTE };
      }
      const quote = await quoteEthSend({
        from: account.address,
        to: params.recipient,
        amountWei: params.baseUnits,
      });
      return { chain: 'eth', quote };
    }
    case 'sol':
      return quoteSol(params);
    case 'sui':
      return quoteSui(params);
  }
}

export type PendingBroadcast =
  | { chain: 'btc' | 'stx' | 'eth' | 'sol'; signed: string }
  | { chain: 'sui'; signed: { txBytesBase64: string; signatureBase64: string } };

export type SendResult =
  | { status: 'accepted'; chain: SendChain; txid: string; feeDisplay: string }
  | { status: 'rejected'; chain: SendChain; reason: string }
  | {
      status: 'uncertain';
      chain: SendChain;
      reason: string;
      pending: PendingBroadcast;
      feeDisplay: string;
    };

const SOL_RENT_REJECTION = /insufficient ?funds ?for ?rent|InsufficientFundsForRent/i;
const INSUFFICIENT_FUNDS = /insufficient (?:funds|lamports|balance)|not enough/i;

/** The node's refusal in plain words; unknown reasons pass through unchanged. */
export function plainRejectionReason(chain: SendChain, reason: string): string {
  if (chain === 'sol' && SOL_RENT_REJECTION.test(reason)) {
    return `Solana refused it: an account would be left below the ${formatBaseUnitsShort(cachedSolRentExemptMinimum(), 9)} SOL minimum. Send more, or send everything.`;
  }
  if (INSUFFICIENT_FUNDS.test(reason)) {
    return 'The network refused it: not enough balance to cover the amount and fee.';
  }
  return reason;
}

function toResult<TSigned>(
  chain: SendChain,
  outcome: BroadcastOutcome<TSigned>,
  feeDisplay: string,
  pending: (signed: TSigned) => PendingBroadcast
): SendResult {
  switch (outcome.status) {
    case 'accepted':
      return { status: 'accepted', chain, txid: outcome.txid, feeDisplay };
    case 'rejected':
      return { status: 'rejected', chain, reason: plainRejectionReason(chain, outcome.reason) };
    case 'uncertain':
      return {
        status: 'uncertain',
        chain,
        reason: outcome.reason,
        pending: pending(outcome.signed),
        feeDisplay,
      };
  }
}

export interface ExecuteSendParams {
  signer: Signer;
  quote: SendQuote;
  /** BTC only: the size-rule notice was shown and accepted for this send. */
  heuristicAcknowledged?: boolean;
  /** BTC only: the user accepted spending coins that hold unprotected assets. */
  unprotectedAcknowledged?: boolean;
  indexer?: BtcUtxoAssetIndexer;
  unprotectedAssetIds?: ReadonlySet<string>;
}

async function executeBtc(
  params: ExecuteSendParams,
  quote: Extract<SendQuote, { chain: 'btc' }>
): Promise<SendResult> {
  if (quote.unprotectedSpends.length > 0 && params.unprotectedAcknowledged !== true) {
    throw new Error('Confirm that this send spends coins holding unprotected assets.');
  }
  const account = await params.signer.getAccount('btc', 0);
  const indexer = params.indexer ?? resolveMobileBtcAssetIndexer();
  const [utxos, indexResult] = await Promise.all([
    fetchBtcUtxos(account.address),
    indexer.fetchAddressUtxoAssets(account.address),
  ]);
  const plan = planBtcSendFromQuote({
    quote: quote.quote,
    utxos,
    indexResult,
    unprotectedAssetIds: params.unprotectedAssetIds,
    heuristicAcknowledged: params.heuristicAcknowledged,
  });
  const { psbtBase64 } = buildUnsignedBtcPsbt({
    inputs: plan.inputs.map((u) => ({ txid: u.txid, vout: u.vout, valueSats: u.valueSats })),
    senderXOnlyPublicKeyHex: account.publicKey,
    recipientAddress: plan.recipient,
    amountSats: plan.amountSats,
    changeAddress: account.address,
    changeSats: plan.changeSats,
    maxFeeSats: plan.maxFeeSats,
  });
  const signed = await params.signer.signTransaction('btc', 0, { psbtBase64 });
  if (signed.encoding !== 'hex') {
    throw new Error('Bitcoin PSBT was not finalized after signing');
  }
  const outcome = await broadcastBtcTxOutcome(signed.signedTransaction);
  return toResult('btc', outcome, feeDisplayFor(quote), (hex) => ({ chain: 'btc', signed: hex }));
}

async function executeStx(
  params: ExecuteSendParams,
  quote: Extract<SendQuote, { chain: 'stx' }>
): Promise<SendResult> {
  // The caps were checked at quote time; check again so a stale or altered quote cannot sign.
  assertStxTransferFee(quote.quote.amountMicroStx, quote.quote.feeMicroStx);
  const account = await params.signer.getAccount('stx', 0);
  const nonce = await fetchStxAccountNonce(account.address);
  const { transactionHex } = await buildUnsignedStxTransfer({
    senderPublicKeyHex: account.publicKey,
    recipientAddress: quote.recipient,
    amountMicroStx: quote.quote.amountMicroStx,
    feeMicroStx: quote.quote.feeMicroStx,
    maxFeeMicroStx: quote.quote.feeMicroStx,
    nonce,
    memo: quote.memo,
  });
  const signed = await params.signer.signTransaction('stx', 0, { transactionHex });
  if (signed.kind !== 'transaction') {
    throw new Error('Stacks signer did not return a serialized transaction');
  }
  const outcome = await broadcastStxTxOutcome(signed.signedTransaction);
  return toResult('stx', outcome, feeDisplayFor(quote), (hex) => ({ chain: 'stx', signed: hex }));
}

async function executeEth(
  params: ExecuteSendParams,
  quote: Extract<SendQuote, { chain: 'eth' }>
): Promise<SendResult> {
  const account = await params.signer.getAccount('eth', 0);
  const [fee, nonce] = await Promise.all([
    prepareEthSendFromQuote(quote.quote),
    fetchEthNonce(account.address),
  ]);
  const unsigned = buildUnsignedEthTransfer({
    chainId: fee.chainId,
    nonce,
    recipientAddress: quote.quote.to,
    amountWei: quote.quote.amountWei,
    gasLimit: fee.gasLimit,
    maxFeePerGasWei: fee.maxFeePerGasWei,
    maxPriorityFeePerGasWei: fee.maxPriorityFeePerGasWei,
  });
  const signed = await params.signer.signTransaction('eth', 0, unsigned.payload);
  if (signed.kind !== 'transaction' || signed.encoding !== 'hex') {
    throw new Error('Ethereum signer did not return a serialized hex transaction');
  }
  const outcome = await broadcastEthTxOutcome(signed.signedTransaction);
  return toResult('eth', outcome, feeDisplayFor(quote), (hex) => ({ chain: 'eth', signed: hex }));
}

async function executeSol(
  params: ExecuteSendParams,
  quote: Extract<SendQuote, { chain: 'sol' }>
): Promise<SendResult> {
  const account = await params.signer.getAccount('sol', 0);
  const { blockhash } = await fetchSolLatestBlockhash();
  const { messageBase64 } = buildUnsignedSolTransfer({
    senderAddress: account.address,
    recipientAddress: quote.recipient,
    amountLamports: quote.amountLamports,
    recentBlockhash: blockhash,
  });
  const signed = await params.signer.signTransaction('sol', 0, {
    messageBase64,
    serializeTransaction: true,
  });
  if (signed.kind !== 'transaction' || signed.encoding !== 'base64') {
    throw new Error('Solana signer did not return a serialized base64 transaction');
  }
  const outcome = await broadcastSolTxOutcome(signed.signedTransaction);
  return toResult('sol', outcome, feeDisplayFor(quote), (tx) => ({ chain: 'sol', signed: tx }));
}

async function executeSui(
  params: ExecuteSendParams,
  quote: Extract<SendQuote, { chain: 'sui' }>
): Promise<SendResult> {
  const account = await params.signer.getAccount('sui', 0);
  const { txBytesBase64 } = await buildSuiTransferTxBytes({
    sender: account.address,
    recipient: quote.recipient,
    amountMist: quote.amountMist,
    gasBudgetMist: quote.fee.gasBudgetMist,
    gasPriceMist: quote.fee.referenceGasPriceMist,
  });
  const signed = await params.signer.signTransaction('sui', 0, { txBytesBase64 });
  if (signed.kind !== 'signature' || signed.encoding !== 'sui-base64') {
    throw new Error('Sui signer did not return a wallet-format signature');
  }
  const outcome = await broadcastSuiTxOutcome({
    txBytesBase64,
    signatureBase64: signed.signature,
  });
  return toResult('sui', outcome, feeDisplayFor(quote), (sui) => ({ chain: 'sui', signed: sui }));
}

/**
 * Step two of a send, after the review: sign exactly what was quoted and
 * broadcast it. Each chain re-checks its live state against the quote first
 * and refuses a higher fee than the one shown.
 */
export function executeSend(params: ExecuteSendParams): Promise<SendResult> {
  const { quote } = params;
  switch (quote.chain) {
    case 'btc':
      return executeBtc(params, quote);
    case 'stx':
      return executeStx(params, quote);
    case 'eth':
      return executeEth(params, quote);
    case 'sol':
      return executeSol(params, quote);
    case 'sui':
      return executeSui(params, quote);
  }
}

/**
 * What a re-broadcast says when the node refuses bytes it may already have
 * seen. "nonce too low", "Blockhash not found", "inputs-missingorspent" and
 * "BadNonce" all mean the first broadcast may have landed.
 */
export const REBROADCAST_REFUSED_MESSAGE = REBROADCAST_CHECK_ACTIVITY;

/**
 * Send the same signed bytes again after an uncertain broadcast. Never
 * re-signs. The package never reports a refusal here as "not sent": it looks
 * the transaction up on chain and returns accepted or uncertain.
 */
export async function rebroadcast(
  pending: PendingBroadcast,
  feeDisplay: string
): Promise<SendResult> {
  switch (pending.chain) {
    case 'btc':
      return toResult(
        'btc',
        await rebroadcastBtcTxOutcome(pending.signed),
        feeDisplay,
        (signed) => ({
          chain: 'btc',
          signed,
        })
      );
    case 'stx':
      return toResult(
        'stx',
        await rebroadcastStxTxOutcome(pending.signed),
        feeDisplay,
        (signed) => ({
          chain: 'stx',
          signed,
        })
      );
    case 'eth':
      return toResult(
        'eth',
        await rebroadcastEthTxOutcome(pending.signed),
        feeDisplay,
        (signed) => ({
          chain: 'eth',
          signed,
        })
      );
    case 'sol':
      return toResult(
        'sol',
        await rebroadcastSolTxOutcome(pending.signed),
        feeDisplay,
        (signed) => ({
          chain: 'sol',
          signed,
        })
      );
    case 'sui':
      return toResult(
        'sui',
        await rebroadcastSuiTxOutcome(pending.signed),
        feeDisplay,
        (signed) => ({
          chain: 'sui',
          signed,
        })
      );
  }
}

/** Key that blocks a second move of the same protected coin while one is uncertain. */
export function moveKey(outpoint: string): string {
  return `btc-move:${outpoint}`;
}

/** The planned move of one protected coin, shown on the review step before signing. */
export interface ProtectedCoinMoveQuote {
  outpoint: string;
  coinValueSats: bigint;
  recipient: string;
  feeRateSatPerVbyte: number;
  inputs: BtcUtxo[];
  feeSats: bigint;
  changeSats: bigint;
}

export function describeMoveQuote(quote: ProtectedCoinMoveQuote): ReviewRow[] {
  return [
    { label: 'Coin moved', value: `${quote.outpoint} (${quote.coinValueSats.toString()} sats)` },
    { label: 'To', value: quote.recipient },
    { label: 'Network fee', value: `${btc(quote.feeSats)} (${quote.feeSats.toString()} sats)` },
    { label: 'Fee rate', value: `${quote.feeRateSatPerVbyte} sat/vB` },
    { label: 'Fee coins spent', value: String(quote.inputs.length - 1) },
    { label: 'Change back to you', value: btc(quote.changeSats) },
  ];
}

async function readVerifiedCoins(params: {
  signer: Signer;
  indexer?: BtcUtxoAssetIndexer;
}): Promise<{
  account: { address: string; publicKey: string };
  utxos: BtcUtxo[];
  indexResult: Extract<
    Awaited<ReturnType<BtcUtxoAssetIndexer['fetchAddressUtxoAssets']>>,
    { status: 'verified' }
  >;
}> {
  const account = await params.signer.getAccount('btc', 0);
  const indexer = params.indexer ?? resolveMobileBtcAssetIndexer();
  const [utxos, indexResult] = await Promise.all([
    fetchBtcUtxos(account.address),
    indexer.fetchAddressUtxoAssets(account.address),
  ]);
  if (indexResult.status !== 'verified') {
    throw new Error(
      `Cannot move protected coin while asset verification is unavailable: ${indexResult.reason}`
    );
  }
  return { account, utxos, indexResult };
}

function findLive(utxos: readonly BtcUtxo[], txid: string, vout: number): BtcUtxo | undefined {
  const target = formatOutpoint(txid, vout);
  return utxos.find((u) => formatOutpoint(u.txid, u.vout) === target);
}

/**
 * Step one of moving a protected coin (Ordinal or Rune UTXO): plan it as
 * Input 0 -> Output 0 with its exact satoshi value while separate verified
 * cardinal coins pay the fee. Nothing is signed.
 */
export async function quoteProtectedCoinMove(params: {
  signer: Signer;
  protectedCoin: BtcUtxo;
  recipient: string;
  feeTier: FeeTier;
  indexer?: BtcUtxoAssetIndexer;
  unprotectedAssetIds?: ReadonlySet<string>;
}): Promise<ProtectedCoinMoveQuote> {
  const recipient = params.recipient.trim();
  const recipientCheck = validateAddress('btc', recipient);
  if (!recipientCheck.valid) {
    throw new Error(recipientCheck.error ?? 'Invalid BTC recipient address.');
  }
  const [{ utxos, indexResult }, rates] = await Promise.all([
    readVerifiedCoins(params),
    fetchBtcFeeRates(),
  ]);
  const live = findLive(utxos, params.protectedCoin.txid, params.protectedCoin.vout);
  if (live === undefined) {
    throw new Error(
      `Selected protected coin ${formatOutpoint(params.protectedCoin.txid, params.protectedCoin.vout)} is no longer unspent. Refresh and try again.`
    );
  }
  const classified = classifyBtcUtxos({
    utxos,
    indexResult,
    unprotectedAssetIds: params.unprotectedAssetIds,
  });
  const feeRateSatPerVbyte = rates[params.feeTier];
  const plan = selectProtectedCoinTransferUtxos({
    protectedCoin: live,
    cardinalUtxos: classified.cardinal,
    feeRateSatPerVbyte,
  });
  return {
    outpoint: formatOutpoint(live.txid, live.vout),
    coinValueSats: live.valueSats,
    recipient,
    feeRateSatPerVbyte,
    inputs: plan.inputs,
    feeSats: plan.feeSats,
    changeSats: plan.changeSats,
  };
}

/**
 * Step two: after a fresh read, sign exactly the quoted inputs and outputs.
 * Refuses if any quoted coin was spent or changed, if a fee coin now carries
 * an asset, or if the fee would be above the quoted fee.
 */
export async function executeProtectedCoinMove(params: {
  signer: Signer;
  quote: ProtectedCoinMoveQuote;
  indexer?: BtcUtxoAssetIndexer;
  unprotectedAssetIds?: ReadonlySet<string>;
}): Promise<SendResult> {
  const { quote } = params;
  const { account, utxos, indexResult } = await readVerifiedCoins(params);
  const cardinal = new Set(
    classifyBtcUtxos({
      utxos,
      indexResult,
      unprotectedAssetIds: params.unprotectedAssetIds,
    }).cardinal.map((u) => formatOutpoint(u.txid, u.vout))
  );
  quote.inputs.forEach((input, index) => {
    const outpoint = formatOutpoint(input.txid, input.vout);
    const live = findLive(utxos, input.txid, input.vout);
    if (live === undefined || live.valueSats !== input.valueSats) {
      throw new Error(`Coin ${outpoint} is no longer available. Review the move again.`);
    }
    if (index > 0 && !cardinal.has(outpoint)) {
      throw new Error(`Fee coin ${outpoint} is now protected. Review the move again.`);
    }
  });

  const { psbtBase64 } = buildUnsignedBtcPsbt({
    inputs: quote.inputs.map((u) => ({ txid: u.txid, vout: u.vout, valueSats: u.valueSats })),
    senderXOnlyPublicKeyHex: account.publicKey,
    recipientAddress: quote.recipient,
    amountSats: quote.coinValueSats,
    changeAddress: account.address,
    changeSats: quote.changeSats,
    maxFeeSats: quote.feeSats,
  });
  const signed = await params.signer.signTransaction('btc', 0, { psbtBase64 });
  if (signed.encoding !== 'hex') {
    throw new Error('Bitcoin PSBT was not finalized after signing');
  }
  const outcome = await broadcastBtcTxOutcome(signed.signedTransaction);
  return toResult(
    'btc',
    outcome,
    `${btc(quote.feeSats)} (${quote.feeRateSatPerVbyte} sat/vB)`,
    (hex) => ({ chain: 'btc', signed: hex })
  );
}
