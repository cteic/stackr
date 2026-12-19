import { z } from 'zod';

import { assertValidAddress } from './address-guard.js';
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

export async function broadcastStxTx(signedTxHex: string): Promise<{ txid: string }> {
  const normalizedHex = signedTxHex.trim().replace(/^0[xX]/, '');
  if (!EVEN_HEX_REGEX.test(normalizedHex)) {
    throw new Error('Invalid signed STX transaction hex');
  }

  const res = await fetch(`${resolveHiroBase()}/v2/transactions`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body: hexToUint8Array(normalizedHex),
  });

  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).trim();
    throw new Error(
      `Failed to broadcast STX transaction: ${res.status} ${res.statusText}${detail ? ` — ${detail}` : ''}`
    );
  }

  const rawBody = (await res.text()).trim();
  const unquoted = rawBody.replace(/^"|"$/g, '').trim();
  const txid = parseOrThrow(HiroBroadcastTxidSchema, unquoted, 'stx.broadcastTx(ingress)');

  return { txid };
}
