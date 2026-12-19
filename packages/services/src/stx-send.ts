import { z } from 'zod';

import { assertValidAddress } from './address-guard.js';
import {
  ALREADY_KNOWN_PATTERN,
  isUncertainHttpStatus,
  postForBroadcast,
  unwrapBroadcastOutcome,
  type BroadcastOutcome,
} from './broadcast-outcome.js';
import { resolveHiroBase } from './hiro-config.js';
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
    if (isUncertainHttpStatus(res.status) || ALREADY_KNOWN_PATTERN.test(detail)) {
      return { status: 'uncertain', reason, signed: normalizedHex };
    }
    return { status: 'rejected', reason, httpStatus: res.status };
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

export async function broadcastStxTx(signedTxHex: string): Promise<{ txid: string }> {
  return unwrapBroadcastOutcome(await broadcastStxTxOutcome(signedTxHex));
}
