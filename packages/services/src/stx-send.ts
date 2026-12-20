import { z } from 'zod';

import { assertValidAddress } from './address-guard.js';
import {
  ALREADY_KNOWN_PATTERN,
  getForBroadcastCheck,
  isUncertainHttpStatus,
  parseJsonText,
  postForBroadcast,
  toRebroadcastOutcome,
  unwrapBroadcastOutcome,
  type BroadcastOutcome,
  type RebroadcastOutcome,
} from './broadcast-outcome.js';
import { resolveHiroBase } from './hiro-config.js';
import { maxStxSend } from './max-send.js';
import { parseOrThrow } from './validate.js';

const EVEN_HEX_REGEX = /^(?:[0-9a-fA-F]{2})+$/;
const STX_TXID_REGEX = /^(?:0x)?[0-9a-fA-F]{64}$/;

/** Minimum microSTX fee floor for a standard STX token transfer. */
export const STX_MIN_TRANSFER_FEE_MICRO_STX = 180n;

/** Serialized size of a single-signature STX transfer; the memo is fixed-width. */
const STX_TRANSFER_BYTES = 180n;

const HiroNonceSchema = z.object({
  possible_next_nonce: z.union([
    z.number().int().nonnegative(),
    z.string().regex(/^\d+$/, 'expected a non-negative integer string'),
  ]),
});

const HiroTransferFeeSchema = z.string().regex(/^\d+$/, 'expected a non-negative integer');

/** The body a Stacks node returns when it refuses a transaction. */
const StxRejectionSchema = z.object({
  txid: z.string().regex(/^[0-9a-fA-F]{64}$/),
  error: z.string(),
  reason: z.string().optional(),
});

const HiroTxStatusSchema = z.object({ tx_status: z.string() });

const HiroBroadcastTxidSchema = z
  .string()
  .regex(STX_TXID_REGEX, 'expected a 64-character hex txid');

function hexToUint8Array(hexString: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(hexString.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(hexString.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export async function fetchStxAccountNonce(address: string): Promise<bigint> {
  assertValidAddress('stx', address);
  const res = await fetch(
    `${resolveHiroBase()}/extended/v1/address/${encodeURIComponent(address)}/nonces`
  );

  if (!res.ok) {
    throw new Error(`Failed to fetch STX account nonce: ${res.status} ${res.statusText}`);
  }

  const data = parseOrThrow(HiroNonceSchema, await res.json(), 'stx.fetchAccountNonce(ingress)');
  return BigInt(data.possible_next_nonce);
}

export async function fetchStxTransferFeeRate(): Promise<bigint> {
  const res = await fetch(`${resolveHiroBase()}/v2/fees/transfer`);

  if (!res.ok) {
    throw new Error(`Failed to fetch STX transfer fee rate: ${res.status} ${res.statusText}`);
  }

  const rawText = (await res.text()).trim();
  const digits = parseOrThrow(HiroTransferFeeSchema, rawText, 'stx.fetchTransferFeeRate(ingress)');
  // `/v2/fees/transfer` returns microSTX per byte, not the fee for a transfer.
  const fee = BigInt(digits) * STX_TRANSFER_BYTES;

  return fee < STX_MIN_TRANSFER_FEE_MICRO_STX ? STX_MIN_TRANSFER_FEE_MICRO_STX : fee;
}

/**
 * Highest fee a plain STX transfer may pay: 1 STX, over 5,000 times the
 * 180 microSTX floor. A transfer fee above it means a broken fee feed.
 */
export const STX_MAX_TRANSFER_FEE_MICRO_STX = 1_000_000n;

/** Fee may be at most half of the amount sent; above that the send is refused. */
export const STX_MAX_FEE_SHARE_BPS = 5_000n;

export interface StxSendQuote {
  amountMicroStx: bigint;
  feeMicroStx: bigint;
  /** amount + fee: what leaves the wallet. */
  totalDebitMicroStx: bigint;
}

/** Check a fee against the absolute cap and the share-of-amount cap. */
export function assertStxTransferFee(amountMicroStx: bigint, feeMicroStx: bigint): void {
  if (amountMicroStx <= 0n) throw new Error('STX send amount must be positive');
  if (feeMicroStx > STX_MAX_TRANSFER_FEE_MICRO_STX) {
    throw new Error(
      `STX fee of ${feeMicroStx} microSTX is above the ${STX_MAX_TRANSFER_FEE_MICRO_STX} microSTX safety cap`
    );
  }
  if (feeMicroStx * 10_000n > amountMicroStx * STX_MAX_FEE_SHARE_BPS) {
    throw new Error('The STX network fee is more than half of the amount');
  }
}

/**
 * Fee and total debit to show before signing. Sign with `quote.feeMicroStx`
 * and pass it as `maxFeeMicroStx` to `buildUnsignedStxTransfer`, so the
 * signed fee is exactly the previewed one.
 */
export async function quoteStxSend(params: { amountMicroStx: bigint }): Promise<StxSendQuote> {
  const feeMicroStx = await fetchStxTransferFeeRate();
  assertStxTransferFee(params.amountMicroStx, feeMicroStx);
  return {
    amountMicroStx: params.amountMicroStx,
    feeMicroStx,
    totalDebitMicroStx: params.amountMicroStx + feeMicroStx,
  };
}

const HiroStxSpendableSchema = z.object({
  balance: z.string().regex(/^\d+$/, 'expected an integer microSTX string'),
  locked: z.string().regex(/^\d+$/, 'expected an integer microSTX string'),
});

/** Balance an STX transfer can spend: the balance minus STX locked for stacking. */
export async function fetchStxSpendableMicroStx(address: string): Promise<bigint> {
  assertValidAddress('stx', address);
  const res = await fetch(
    `${resolveHiroBase()}/extended/v1/address/${encodeURIComponent(address)}/stx`
  );
  if (!res.ok) {
    throw new Error(`Failed to fetch STX balance: ${res.status} ${res.statusText}`);
  }
  const data = parseOrThrow(
    HiroStxSpendableSchema,
    await res.json(),
    'stx.fetchSpendable(ingress)'
  );
  const spendable = BigInt(data.balance) - BigInt(data.locked);
  return spendable > 0n ? spendable : 0n;
}

const HiroPendingNoncesSchema = z.object({
  last_mempool_tx_nonce: z.number().int().nonnegative().nullable(),
  last_executed_tx_nonce: z.number().int().nonnegative().nullable(),
});

/**
 * Whether the address has its own transaction waiting in the mempool: its
 * latest mempool nonce is past its latest executed one.
 */
export async function fetchStxHasPendingOutgoing(address: string): Promise<boolean> {
  assertValidAddress('stx', address);
  const res = await fetch(
    `${resolveHiroBase()}/extended/v1/address/${encodeURIComponent(address)}/nonces`
  );
  if (!res.ok) {
    throw new Error(`Failed to fetch STX account nonces: ${res.status} ${res.statusText}`);
  }
  const data = parseOrThrow(HiroPendingNoncesSchema, await res.json(), 'stx.fetchPending(ingress)');
  const mempool = data.last_mempool_tx_nonce;
  const executed = data.last_executed_tx_nonce;
  return mempool !== null && (executed === null || mempool > executed);
}

/** Why Max is refused while an earlier STX send is unconfirmed. */
export const STX_MAX_PENDING_MESSAGE =
  'An earlier STX send from this wallet is still pending, so its amount and fee are not yet out of the balance. Wait for it to confirm, then use Max.';

/**
 * Quote for sending the whole spendable balance: the fee is read first, then
 * the amount is the balance minus that fee, so the quote's total debit equals
 * the balance. Refused while the sender has a transaction in the mempool:
 * the confirmed balance does not yet count it, and a Max mined after it would
 * abort and still pay its fee. Throws a plain message when nothing can be sent.
 */
export async function quoteStxMaxSend(params: { address: string }): Promise<StxSendQuote> {
  const [spendableMicroStx, pending, feeMicroStx] = await Promise.all([
    fetchStxSpendableMicroStx(params.address),
    fetchStxHasPendingOutgoing(params.address),
    fetchStxTransferFeeRate(),
  ]);
  if (pending) throw new Error(STX_MAX_PENDING_MESSAGE);
  const max = maxStxSend({ spendableMicroStx, feeMicroStx });
  if (max.status !== 'ok') {
    throw new Error('Not enough STX to cover the network fee, so there is nothing to send.');
  }
  assertStxTransferFee(max.amount, feeMicroStx);
  return {
    amountMicroStx: max.amount,
    feeMicroStx,
    totalDebitMicroStx: max.amount + feeMicroStx,
  };
}

/** Broadcast a signed STX transaction and say what happened; see `BroadcastOutcome`. */
export async function broadcastStxTxOutcome(
  signedTxHex: string
): Promise<BroadcastOutcome<string>> {
  const normalizedHex = signedTxHex.trim().replace(/^0[xX]/, '');
  if (!EVEN_HEX_REGEX.test(normalizedHex)) {
    throw new Error('Invalid signed STX transaction hex');
  }

  const res = await postForBroadcast(`${resolveHiroBase()}/v2/transactions`, {
    headers: { 'content-type': 'application/octet-stream' },
    body: hexToUint8Array(normalizedHex),
  });
  if (res.kind === 'network') {
    return { status: 'uncertain', reason: `STX broadcast: ${res.reason}`, signed: normalizedHex };
  }

  const detail = res.text.trim();
  if (!res.ok) {
    const reason = `Failed to broadcast STX transaction: ${res.status} ${res.statusText}${detail ? ` — ${detail}` : ''}`;
    const rejection = StxRejectionSchema.safeParse(parseJsonText(detail));
    const rejectedTxid = rejection.success ? `0x${rejection.data.txid}` : undefined;
    if (ALREADY_KNOWN_PATTERN.test(detail)) {
      if (rejectedTxid !== undefined) return { status: 'accepted', txid: rejectedTxid };
      return { status: 'uncertain', reason, signed: normalizedHex };
    }
    if (isUncertainHttpStatus(res.status)) {
      return { status: 'uncertain', reason, signed: normalizedHex };
    }
    return { status: 'rejected', reason, httpStatus: res.status, txid: rejectedTxid };
  }

  const unquoted = detail.replace(/^"|"$/g, '').trim();
  const parsed = HiroBroadcastTxidSchema.safeParse(unquoted);
  if (!parsed.success) {
    return {
      status: 'uncertain',
      reason: `stx.broadcastTx(ingress) failed validation: ${parsed.error.message}`,
      signed: normalizedHex,
    };
  }
  return { status: 'accepted', txid: parsed.data };
}

/**
 * Send the same signed STX transaction again after an uncertain result. A
 * repeat that already landed is refused with BadNonce or
 * ConflictingNonceInMempool, so a refusal is never final here: the txid from
 * the refusal is looked up, and a pending or successful transaction counts as
 * accepted. Anything else is uncertain, so the app never signs a second
 * payment.
 */
export async function rebroadcastStxTxOutcome(
  signedTxHex: string
): Promise<RebroadcastOutcome<string>> {
  const outcome = await broadcastStxTxOutcome(signedTxHex);
  if (outcome.status !== 'rejected') return outcome;
  const normalizedHex = signedTxHex.trim().replace(/^0[xX]/, '');
  if (outcome.txid !== undefined) {
    const res = await getForBroadcastCheck(`${resolveHiroBase()}/extended/v1/tx/${outcome.txid}`);
    if (res.kind === 'response' && res.ok) {
      const tx = HiroTxStatusSchema.safeParse(parseJsonText(res.text));
      if (tx.success && (tx.data.tx_status === 'success' || tx.data.tx_status === 'pending')) {
        return { status: 'accepted', txid: outcome.txid };
      }
    }
  }
  return toRebroadcastOutcome(outcome, normalizedHex);
}

export async function broadcastStxTx(signedTxHex: string): Promise<{ txid: string }> {
  return unwrapBroadcastOutcome(await broadcastStxTxOutcome(signedTxHex));
}
