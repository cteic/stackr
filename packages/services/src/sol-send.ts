import { base58, base64 } from '@scure/base';
import { z } from 'zod';

import {
  ALREADY_KNOWN_PATTERN,
  isUncertainHttpStatus,
  parseJsonText,
  postForBroadcast,
  toRebroadcastOutcome,
  unwrapBroadcastOutcome,
  type BroadcastOutcome,
  type RebroadcastOutcome,
} from './broadcast-outcome.js';
import { resolveSolanaRpcUrl } from './sol-rpc.js';
import { parseOrThrow } from './validate.js';

const BASE58_BLOCKHASH_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const BASE58_SIGNATURE_REGEX = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;
const BASE64_REGEX = /^[A-Za-z0-9+/]+={0,2}$/;

/** Standard single-signature Solana base transaction fee (5,000 lamports = 0.000005 SOL). */
export const SOL_BASE_FEE_LAMPORTS = 5_000n;

export interface SolBlockhashInfo {
  blockhash: string;
  lastValidBlockHeight: number;
}

const SolJsonRpcEnvelopeSchema = z.object({
  result: z.unknown().optional(),
  error: z
    .object({
      code: z.number().optional(),
      message: z.string(),
    })
    .optional(),
});

const SolLatestBlockhashResultSchema = z.object({
  value: z.object({
    blockhash: z.string().regex(BASE58_BLOCKHASH_REGEX, 'expected a base58 Solana blockhash'),
    lastValidBlockHeight: z.number().int().nonnegative(),
  }),
});

const SolBroadcastSignatureSchema = z
  .string()
  .regex(BASE58_SIGNATURE_REGEX, 'expected a base58 Solana transaction signature');

async function callSolRpc(method: string, params: readonly unknown[]): Promise<unknown> {
  const res = await fetch(resolveSolanaRpcUrl(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method,
      params,
    }),
  });

  if (!res.ok) {
    throw new Error(`SOL RPC ${method} failed: ${res.status} ${res.statusText}`);
  }

  const envelope = parseOrThrow(
    SolJsonRpcEnvelopeSchema,
    await res.json(),
    `sol.${method}(ingress)`
  );

  if (envelope.error !== undefined) {
    throw new Error(`SOL RPC ${method} error: ${envelope.error.message}`);
  }
  if (envelope.result === undefined) {
    throw new Error(`SOL RPC ${method} returned no result`);
  }

  return envelope.result;
}

export async function fetchSolLatestBlockhash(): Promise<SolBlockhashInfo> {
  const raw = await callSolRpc('getLatestBlockhash', [{ commitment: 'finalized' }]);
  const data = parseOrThrow(
    SolLatestBlockhashResultSchema,
    raw,
    'sol.fetchLatestBlockhash(ingress)'
  );
  return {
    blockhash: data.value.blockhash,
    lastValidBlockHeight: data.value.lastValidBlockHeight,
  };
}

/** Broadcast a signed SOL transaction and say what happened; see `BroadcastOutcome`. */
export async function broadcastSolTxOutcome(
  signedTxBase64: string
): Promise<BroadcastOutcome<string>> {
  const normalized = signedTxBase64.trim();
  if (normalized.length === 0 || normalized.length % 4 !== 0 || !BASE64_REGEX.test(normalized)) {
    throw new Error('Invalid signed SOL transaction base64');
  }

  const res = await postForBroadcast(resolveSolanaRpcUrl(), {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'sendTransaction',
      params: [normalized, { encoding: 'base64', preflightCommitment: 'confirmed' }],
    }),
  });
  if (res.kind === 'network') {
    return { status: 'uncertain', reason: `SOL broadcast: ${res.reason}`, signed: normalized };
  }
  if (!res.ok) {
    const reason = `SOL RPC sendTransaction failed: ${res.status} ${res.statusText}`;
    return isUncertainHttpStatus(res.status)
      ? { status: 'uncertain', reason, signed: normalized }
      : { status: 'rejected', reason, httpStatus: res.status };
  }

  let body: unknown;
  try {
    body = JSON.parse(res.text);
  } catch {
    return {
      status: 'uncertain',
      reason: 'sol.broadcastTx(ingress) failed validation: not JSON',
      signed: normalized,
    };
  }
  const envelope = SolJsonRpcEnvelopeSchema.safeParse(body);
  if (!envelope.success) {
    return {
      status: 'uncertain',
      reason: `sol.broadcastTx(ingress) failed validation: ${envelope.error.message}`,
      signed: normalized,
    };
  }
  if (envelope.data.error !== undefined) {
    const reason = `SOL RPC sendTransaction error: ${envelope.data.error.message}`;
    if (ALREADY_KNOWN_PATTERN.test(envelope.data.error.message)) {
      const txid = solSignatureOf(normalized);
      if (txid !== undefined) return { status: 'accepted', txid };
      return { status: 'uncertain', reason, signed: normalized };
    }
    return { status: 'rejected', reason };
  }
  const parsed = SolBroadcastSignatureSchema.safeParse(envelope.data.result);
  if (!parsed.success) {
    return {
      status: 'uncertain',
      reason: `sol.broadcastTx(ingress) failed validation: ${parsed.error.message}`,
      signed: normalized,
    };
  }
  return { status: 'accepted', txid: parsed.data };
}

/**
 * The transaction ID of a signed Solana transaction: its first signature, in
 * base58. `undefined` when the bytes are too short to hold one.
 */
export function solSignatureOf(signedTxBase64: string): string | undefined {
  let bytes: Uint8Array;
  try {
    bytes = base64.decode(signedTxBase64);
  } catch {
    return undefined;
  }
  const count = bytes[0];
  if (count === undefined || count === 0 || count > 0x7f || bytes.length < 65) return undefined;
  return base58.encode(bytes.subarray(1, 65));
}

const SolSignatureStatusesSchema = z.object({
  value: z.array(z.object({ err: z.unknown() }).nullable()),
});

/**
 * Send the same signed SOL transaction again after an uncertain result. A
 * repeat that already landed can be refused ("Blockhash not found" once the
 * blockhash expires), so a refusal is never final here: the signature is
 * looked up, and a transaction that landed without error counts as accepted.
 * Anything else is uncertain, so the app never signs a second payment.
 */
export async function rebroadcastSolTxOutcome(
  signedTxBase64: string
): Promise<RebroadcastOutcome<string>> {
  const outcome = await broadcastSolTxOutcome(signedTxBase64);
  if (outcome.status !== 'rejected') return outcome;
  const normalized = signedTxBase64.trim();
  const txid = solSignatureOf(normalized);
  if (txid !== undefined) {
    const res = await postForBroadcast(resolveSolanaRpcUrl(), {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getSignatureStatuses',
        params: [[txid], { searchTransactionHistory: true }],
      }),
    });
    if (res.kind === 'response' && res.ok) {
      const envelope = SolJsonRpcEnvelopeSchema.safeParse(parseJsonText(res.text));
      const statuses = envelope.success
        ? SolSignatureStatusesSchema.safeParse(envelope.data.result)
        : undefined;
      const [status] = statuses?.success ? statuses.data.value : [];
      if (status !== undefined && status !== null && status.err === null) {
        return { status: 'accepted', txid };
      }
    }
  }
  return toRebroadcastOutcome(outcome, normalized);
}

export async function broadcastSolTx(signedTxBase64: string): Promise<{ txid: string }> {
  return unwrapBroadcastOutcome(await broadcastSolTxOutcome(signedTxBase64));
}
