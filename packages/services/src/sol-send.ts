import { z } from 'zod';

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

export async function broadcastSolTx(signedTxBase64: string): Promise<{ txid: string }> {
  const normalized = signedTxBase64.trim();
  if (normalized.length === 0 || normalized.length % 4 !== 0 || !BASE64_REGEX.test(normalized)) {
    throw new Error('Invalid signed SOL transaction base64');
  }

  const rawSig = await callSolRpc('sendTransaction', [
    normalized,
    { encoding: 'base64', preflightCommitment: 'confirmed' },
  ]);
  const signature = parseOrThrow(SolBroadcastSignatureSchema, rawSig, 'sol.broadcastTx(ingress)');
  return { txid: signature };
}
