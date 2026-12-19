import { validateAddress } from '@stackr/models';

import {
  BTC_DUST_THRESHOLD_SATS,
  BTC_HELD_BACK_MAX_SATS,
  selectBtcUtxos,
  type BtcUtxo,
  type BtcUtxoSelection,
} from './btc-send.js';
import {
  BtcAssetVerificationError,
  classifyBtcUtxos,
  formatOutpoint,
  selectVerifiedBtcUtxos,
  type ClassifiedBtcUtxos,
  type UtxoIndexResult,
} from './btc-utxo-protection.js';

/**
 * How coins are kept safe from accidental Ordinal or Rune spends:
 *
 * - `verified`: an asset indexer checked every coin.
 * - `heuristic`: no indexer is configured, so the size rule applies: only
 *   confirmed coins above 10,000 sats are spent. It cannot see an asset on a
 *   larger coin, so the app must show a notice and get an acknowledgement.
 * - `unavailable`: an indexer is configured but failed. Sends stay blocked.
 */
export type BtcProtectionMode = 'verified' | 'heuristic' | 'unavailable';

export const BTC_HEURISTIC_PROTECTION_NOTICE =
  'No Ordinals or Runes indexer is set up, so this wallet only spends confirmed coins above 10,000 sats. An inscription or rune on a larger coin cannot be detected and could be sent with it.';

/**
 * Highest fee rate a send may use. Mainnet fees have spiked into the
 * hundreds of sat/vB for hours at a time, but no sustained market rate has
 * reached 1,000 sat/vB. A rate above it means a broken or hostile fee feed,
 * such as one answering in sat/kvB.
 */
export const BTC_MAX_FEE_RATE_SAT_PER_VBYTE = 1_000;

/** Fee may be at most half of the amount sent; above that the send is refused. */
export const BTC_MAX_FEE_SHARE_BPS = 5_000n;

/** Bitcoin Core's dust limit for a P2TR (and P2WSH) output at the default dust relay fee. */
export const BTC_P2TR_DUST_SATS = 330n;

const BPS = 10_000n;

export interface BtcSendQuote {
  recipient: string;
  amountSats: bigint;
  feeRateSatPerVbyte: number;
  feeSats: bigint;
  inputs: BtcUtxo[];
  inputCount: number;
  changeSats: bigint;
  /** amount + fee: what leaves the wallet. */
  totalDebitSats: bigint;
  protectionMode: Exclude<BtcProtectionMode, 'unavailable'>;
  /** True when protection is the size rule only; the app must show the notice. */
  protectionIsHeuristic: boolean;
  protectionNotice: string | null;
}

export interface BtcSendPlan {
  inputs: BtcUtxo[];
  recipient: string;
  amountSats: bigint;
  changeSats: bigint;
  feeSats: bigint;
  /** Pass to `buildUnsignedBtcPsbt` as `maxFeeSats`. */
  maxFeeSats: bigint;
}

export class BtcFeeGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BtcFeeGuardError';
  }
}

export function resolveBtcProtectionMode(indexResult: UtxoIndexResult): BtcProtectionMode {
  if (indexResult.status === 'verified') return 'verified';
  if (indexResult.status === 'unconfigured') return 'heuristic';
  return 'unavailable';
}

/** Dust limit for the recipient's output type: 330 sats for P2TR, 546 otherwise. */
export function btcRecipientDustLimitSats(recipient: string): bigint {
  return recipient.toLowerCase().startsWith('bc1p') ? BTC_P2TR_DUST_SATS : BTC_DUST_THRESHOLD_SATS;
}

function isSizeRuleSpendable(utxo: BtcUtxo): boolean {
  return utxo.confirmed && utxo.valueSats > BTC_HELD_BACK_MAX_SATS;
}

/**
 * Coin view for the size rule, for when no indexer is configured. Confirmed
 * coins above 10,000 sats are spendable; everything else is held back.
 */
export function classifyBtcUtxosBySizeRule(utxos: readonly BtcUtxo[]): ClassifiedBtcUtxos {
  const spendable = utxos.filter(isSizeRuleSpendable);
  return {
    verificationStatus: 'unconfigured',
    verificationReason: BTC_HEURISTIC_PROTECTION_NOTICE,
    cardinal: spendable,
    spendable,
    protected: utxos
      .filter((utxo) => !isSizeRuleSpendable(utxo))
      .map((utxo) => ({
        utxo,
        outpoint: formatOutpoint(utxo.txid, utxo.vout),
        assets: [],
        remainingProtectedAssets: [],
        reasons: [
          utxo.confirmed
            ? 'Held back: 10,000 sats or less, so it may carry an Ordinal or Rune'
            : 'Held back: unconfirmed',
        ],
        canMoveSafely: false,
      })),
  };
}

/**
 * Classify coins for display under whichever protection applies. A failed
 * indexer keeps its fail-closed result; only a missing indexer uses the size rule.
 */
export function classifyBtcUtxosForSend(params: {
  utxos: readonly BtcUtxo[];
  indexResult: UtxoIndexResult;
  unprotectedAssetIds?: ReadonlySet<string>;
}): ClassifiedBtcUtxos & { protectionMode: BtcProtectionMode } {
  const protectionMode = resolveBtcProtectionMode(params.indexResult);
  if (protectionMode === 'heuristic') {
    return { ...classifyBtcUtxosBySizeRule(params.utxos), protectionMode };
  }
  return { ...classifyBtcUtxos(params), protectionMode };
}

function selectForMode(params: {
  utxos: readonly BtcUtxo[];
  indexResult: UtxoIndexResult;
  amountSats: bigint;
  feeRateSatPerVbyte: number;
  unprotectedAssetIds?: ReadonlySet<string>;
}): { selection: BtcUtxoSelection; mode: Exclude<BtcProtectionMode, 'unavailable'> } {
  const mode = resolveBtcProtectionMode(params.indexResult);
  if (mode === 'verified') {
    return { selection: selectVerifiedBtcUtxos(params), mode };
  }
  if (mode === 'heuristic') {
    return {
      selection: selectBtcUtxos({
        utxos: params.utxos.filter((utxo) => utxo.confirmed),
        amountSats: params.amountSats,
        feeRateSatPerVbyte: params.feeRateSatPerVbyte,
      }),
      mode,
    };
  }
  if (params.indexResult.status === 'failed') {
    throw new BtcAssetVerificationError('failed', params.indexResult.reason);
  }
  throw new BtcAssetVerificationError('failed', 'Asset verification is unavailable');
}

function assertFeeRate(feeRateSatPerVbyte: number): void {
  if (!Number.isFinite(feeRateSatPerVbyte) || feeRateSatPerVbyte <= 0) {
    throw new BtcFeeGuardError('BTC fee rate must be a positive number');
  }
  if (feeRateSatPerVbyte > BTC_MAX_FEE_RATE_SAT_PER_VBYTE) {
    throw new BtcFeeGuardError(
      `BTC fee rate of ${feeRateSatPerVbyte} sat/vB is above the ${BTC_MAX_FEE_RATE_SAT_PER_VBYTE} sat/vB safety cap`
    );
  }
}

/**
 * Run the real coin selection for a send and return what the app shows
 * before signing: fee, fee rate, input count, change and total debit, plus
 * the protection mode in force. Refuses dust amounts, fee rates above the
 * safety cap, and fees above half the amount.
 */
export function quoteBtcSend(params: {
  utxos: readonly BtcUtxo[];
  indexResult: UtxoIndexResult;
  recipient: string;
  amountSats: bigint;
  feeRateSatPerVbyte: number;
  unprotectedAssetIds?: ReadonlySet<string>;
  maxFeeShareBps?: bigint;
}): BtcSendQuote {
  const recipient = params.recipient.trim();
  const check = validateAddress('btc', recipient);
  if (!check.valid) throw new Error(check.error ?? 'Invalid BTC recipient address');
  const dustLimit = btcRecipientDustLimitSats(recipient);
  if (params.amountSats < dustLimit) {
    throw new Error(`BTC amount must be at least ${dustLimit} sats for this address type`);
  }
  assertFeeRate(params.feeRateSatPerVbyte);

  const { selection, mode } = selectForMode(params);
  const maxShare = params.maxFeeShareBps ?? BTC_MAX_FEE_SHARE_BPS;
  if (selection.feeSats * BPS > params.amountSats * maxShare) {
    throw new BtcFeeGuardError(
      `The network fee of ${selection.feeSats} sats is more than ${Number(maxShare) / 100}% of the amount`
    );
  }

  return {
    recipient,
    amountSats: params.amountSats,
    feeRateSatPerVbyte: params.feeRateSatPerVbyte,
    feeSats: selection.feeSats,
    inputs: selection.inputs,
    inputCount: selection.inputs.length,
    changeSats: selection.changeSats,
    totalDebitSats: params.amountSats + selection.feeSats,
    protectionMode: mode,
    protectionIsHeuristic: mode === 'heuristic',
    protectionNotice: mode === 'heuristic' ? BTC_HEURISTIC_PROTECTION_NOTICE : null,
  };
}

/**
 * Turn an approved quote into the exact inputs and outputs to sign, after a
 * fresh read of the wallet's coins and indexer. Signs the quoted inputs, so
 * the fee cannot drift from the preview. Throws if a quoted coin was spent,
 * if protection weakened or now flags a quoted coin, if a heuristic quote was
 * not acknowledged, or if the fee would exceed `maxFeeSats` (the quoted fee by
 * default).
 */
export function planBtcSendFromQuote(params: {
  quote: BtcSendQuote;
  utxos: readonly BtcUtxo[];
  indexResult: UtxoIndexResult;
  unprotectedAssetIds?: ReadonlySet<string>;
  heuristicAcknowledged?: boolean;
  maxFeeSats?: bigint;
}): BtcSendPlan {
  const { quote } = params;
  const mode = resolveBtcProtectionMode(params.indexResult);
  if (mode === 'unavailable' && params.indexResult.status === 'failed') {
    throw new BtcAssetVerificationError('failed', params.indexResult.reason);
  }
  if (mode !== quote.protectionMode) {
    throw new Error('Coin protection changed since the quote. Review the send again.');
  }
  if (mode === 'heuristic' && params.heuristicAcknowledged !== true) {
    throw new Error('Acknowledge the Ordinals and Runes notice before sending.');
  }

  const live = new Map(params.utxos.map((utxo) => [formatOutpoint(utxo.txid, utxo.vout), utxo]));
  const spendable =
    mode === 'verified'
      ? new Set(
          classifyBtcUtxos({
            utxos: params.utxos,
            indexResult: params.indexResult,
            unprotectedAssetIds: params.unprotectedAssetIds,
          }).spendable.map((utxo) => formatOutpoint(utxo.txid, utxo.vout))
        )
      : new Set(
          params.utxos.filter(isSizeRuleSpendable).map((u) => formatOutpoint(u.txid, u.vout))
        );

  let totalInputSats = 0n;
  for (const input of quote.inputs) {
    const outpoint = formatOutpoint(input.txid, input.vout);
    const current = live.get(outpoint);
    if (current === undefined || current.valueSats !== input.valueSats) {
      throw new Error(`Coin ${outpoint} is no longer available. Review the send again.`);
    }
    if (!spendable.has(outpoint)) {
      throw new Error(`Coin ${outpoint} is now protected. Review the send again.`);
    }
    totalInputSats += input.valueSats;
  }

  const feeSats = totalInputSats - quote.amountSats - quote.changeSats;
  const maxFeeSats = params.maxFeeSats ?? quote.feeSats;
  if (feeSats < 0n || feeSats > maxFeeSats) {
    throw new BtcFeeGuardError(
      `BTC fee of ${feeSats} sats is above the approved ${maxFeeSats} sats. Review the send again.`
    );
  }

  return {
    inputs: quote.inputs,
    recipient: quote.recipient,
    amountSats: quote.amountSats,
    changeSats: quote.changeSats,
    feeSats,
    maxFeeSats,
  };
}
