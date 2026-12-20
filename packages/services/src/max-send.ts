/**
 * The arithmetic behind a "Max" send: the largest amount that leaves exactly
 * the fee. Every function here is pure and works in integer base units
 * (sats, microSTX, wei, lamports, MIST) with bigint only, so the amount a
 * quote shows is the amount that is signed, with no rounding anywhere.
 *
 * Each chain's quote reads the balance and the fee, then calls one of these.
 * The result feeds the same quote object the review and sign steps use.
 */

import { estimateTaprootVbytes, type BtcUtxo } from './btc-send.js';

/** Shown on the review of a SOL max send, which leaves 0 SOL in the account. */
export const SOL_MAX_SEND_NOTE =
  'Max sends everything except the fee, so this account is left with 0 SOL. Solana closes an empty account; it can still receive SOL later.';

/** Shown on the review of any SOL send that leaves the sender's account at 0 SOL. */
export const SOL_EMPTIES_ACCOUNT_NOTICE =
  'This empties your Solana account. It reopens when it next receives SOL.';

/**
 * What the sender holds after a SOL send. A send to its own address moves the
 * amount out and straight back, so only the fee leaves the account.
 */
function solSenderRemaining(params: {
  balanceLamports: bigint;
  amountLamports: bigint;
  feeLamports: bigint;
  selfTransfer?: boolean;
}): bigint {
  const spent =
    params.selfTransfer === true ? params.feeLamports : params.amountLamports + params.feeLamports;
  return params.balanceLamports - spent;
}

/**
 * The review notice for a SOL send, from the quote alone: the notice when the
 * balance minus the amount and the fee is exactly 0 lamports, otherwise null.
 * A send that would leave a balance above 0 but below rent is refused before
 * review, so 0 is the only way a reviewed send drops the sender below rent.
 * A send to the sender's own address keeps the amount, so only the fee counts.
 */
export function solEmptiesAccountNotice(params: {
  balanceLamports: bigint;
  amountLamports: bigint;
  feeLamports: bigint;
  selfTransfer?: boolean;
}): string | null {
  const { balanceLamports, amountLamports, feeLamports } = params;
  if (balanceLamports < 0n || amountLamports < 0n || feeLamports < 0n) {
    throw new RangeError('SOL amounts must not be negative');
  }
  return solSenderRemaining(params) === 0n ? SOL_EMPTIES_ACCOUNT_NOTICE : null;
}

/** Shown on the review of an ETH max send, where the fee is a cap. */
export const ETH_MAX_SEND_NOTE =
  'Max reserves the most the fee can be. Whatever the fee does not use stays in your wallet.';

/** Shown on the review of a SUI max send, where the gas budget is a cap. */
export const SUI_MAX_SEND_NOTE =
  'Max reserves the full gas budget. Whatever the fee does not use stays in your wallet.';

export type MaxSendResult =
  | {
      status: 'ok';
      /** What the recipient receives. */
      amount: bigint;
      /** The fee the quote reserves: the signed fee, or the most it can be. */
      fee: bigint;
      /** What stays in the account once the fee is paid in full. */
      remaining: bigint;
    }
  /** The balance does not cover the fee, or covers it exactly. */
  | { status: 'insufficient'; balance: bigint; fee: bigint }
  /** Something is left after the fee, but less than the chain or the recipient accepts. */
  | { status: 'below-minimum'; amount: bigint; minimum: bigint };

function assertNonNegative(name: string, value: bigint): void {
  if (value < 0n) throw new RangeError(`${name} must not be negative`);
}

/**
 * Balance minus fee, with nothing left over. `minimumAmount` is the smallest
 * amount the chain or the recipient accepts (1 base unit by default).
 */
export function maxSendAfterFee(params: {
  balance: bigint;
  fee: bigint;
  minimumAmount?: bigint;
}): MaxSendResult {
  const { balance, fee } = params;
  const minimumAmount = params.minimumAmount ?? 1n;
  assertNonNegative('balance', balance);
  assertNonNegative('fee', fee);
  if (minimumAmount < 1n) throw new RangeError('minimumAmount must be at least 1');
  if (balance <= fee) return { status: 'insufficient', balance, fee };
  const amount = balance - fee;
  if (amount < minimumAmount) return { status: 'below-minimum', amount, minimum: minimumAmount };
  return { status: 'ok', amount, fee, remaining: 0n };
}

/** Fee for a transaction that spends `inputCount` Taproot coins to one output and no change. */
export function btcNoChangeFeeSats(inputCount: number, feeRateSatPerVbyte: number): bigint {
  if (!Number.isInteger(inputCount) || inputCount < 1) {
    throw new RangeError('inputCount must be a positive integer');
  }
  if (!Number.isInteger(feeRateSatPerVbyte) || feeRateSatPerVbyte < 1) {
    throw new RangeError('A max send needs a whole-number fee rate of at least 1 sat/vB');
  }
  return BigInt(estimateTaprootVbytes(inputCount, 1)) * BigInt(feeRateSatPerVbyte);
}

/**
 * BTC: every spendable coin in, one output, no change. `spendable` must
 * already exclude protected and held-back coins. The amount must clear the
 * recipient's dust limit.
 */
export function maxBtcSend(params: {
  spendable: readonly BtcUtxo[];
  feeRateSatPerVbyte: number;
  dustLimitSats: bigint;
}): MaxSendResult {
  const balance = params.spendable.reduce((sum, utxo) => sum + utxo.valueSats, 0n);
  if (params.spendable.length === 0) return { status: 'insufficient', balance, fee: 0n };
  const fee = btcNoChangeFeeSats(params.spendable.length, params.feeRateSatPerVbyte);
  return maxSendAfterFee({ balance, fee, minimumAmount: params.dustLimitSats });
}

/** STX: unlocked balance minus the transfer fee. */
export function maxStxSend(params: {
  spendableMicroStx: bigint;
  feeMicroStx: bigint;
}): MaxSendResult {
  return maxSendAfterFee({ balance: params.spendableMicroStx, fee: params.feeMicroStx });
}

/** ETH: balance minus the most the fee can be (gas limit x max fee per gas). */
export function maxEthSend(params: { balanceWei: bigint; maxFeeWei: bigint }): MaxSendResult {
  return maxSendAfterFee({ balance: params.balanceWei, fee: params.maxFeeWei });
}

/**
 * SOL: balance minus the fee, which empties the account. Solana accepts an
 * account at exactly 0 lamports, so this never leaves a balance below the
 * rent-exempt minimum. A recipient that holds no SOL must receive at least
 * that minimum.
 */
export function maxSolSend(params: {
  balanceLamports: bigint;
  feeLamports: bigint;
  rentExemptMinimumLamports: bigint;
  recipientFunded: boolean;
}): MaxSendResult {
  assertNonNegative('rentExemptMinimumLamports', params.rentExemptMinimumLamports);
  const minimum = params.recipientFunded ? 1n : params.rentExemptMinimumLamports;
  return maxSendAfterFee({
    balance: params.balanceLamports,
    fee: params.feeLamports,
    minimumAmount: minimum > 0n ? minimum : 1n,
  });
}

/** SUI: total of the coins that pay gas, minus the gas budget. */
export function maxSuiSend(params: { totalMist: bigint; gasBudgetMist: bigint }): MaxSendResult {
  return maxSendAfterFee({ balance: params.totalMist, fee: params.gasBudgetMist });
}

export type SolRentProblem =
  | { kind: 'insufficient'; totalLamports: bigint }
  | { kind: 'sender-below-rent'; remainingLamports: bigint }
  | { kind: 'recipient-below-rent' };

/**
 * The Solana rent rules for one send, checked before anything is signed. An
 * account must end at 0 lamports or at least the rent-exempt minimum, and a
 * recipient with no SOL is a new account, so it must receive the minimum.
 * `selfTransfer` marks a send to the sender's own address: the account must
 * still hold the amount and the fee, but it ends with the balance minus the
 * fee, and it is never a new recipient. Returns `null` when the send is allowed.
 */
export function solRentProblem(params: {
  balanceLamports: bigint;
  amountLamports: bigint;
  feeLamports: bigint;
  recipientLamports: bigint;
  rentExemptMinimumLamports: bigint;
  selfTransfer?: boolean;
}): SolRentProblem | null {
  const total = params.amountLamports + params.feeLamports;
  if (total > params.balanceLamports) return { kind: 'insufficient', totalLamports: total };
  const remaining = solSenderRemaining(params);
  if (remaining > 0n && remaining < params.rentExemptMinimumLamports) {
    return { kind: 'sender-below-rent', remainingLamports: remaining };
  }
  if (
    params.selfTransfer !== true &&
    params.recipientLamports === 0n &&
    params.amountLamports < params.rentExemptMinimumLamports
  ) {
    return { kind: 'recipient-below-rent' };
  }
  return null;
}
