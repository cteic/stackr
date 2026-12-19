import { z } from 'zod';

import { assertValidAddress } from './address-guard.js';
import {
  ALREADY_KNOWN_PATTERN,
  isUncertainHttpStatus,
  postForBroadcast,
  unwrapBroadcastOutcome,
  type BroadcastOutcome,
} from './broadcast-outcome.js';
import { resolveEthRpcUrl } from './eth-rpc.js';
import { parseOrThrow } from './validate.js';

const HEX_QUANTITY_REGEX = /^0x[0-9a-fA-F]+$/;
const EVEN_HEX_0X_REGEX = /^0x(?:[0-9a-fA-F]{2})+$/;
const ETH_TX_HASH_REGEX = /^0x[0-9a-fA-F]{64}$/;
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

/** Standard gas limit for a native ETH transfer to an EOA. */
export const ETH_TRANSFER_GAS_LIMIT = 21_000n;

/** Ethereum mainnet EIP-155 chain ID. */
export const ETH_MAINNET_CHAIN_ID = 1;

/** Fallback priority tip (1.5 gwei) if RPC returns zero. */
export const ETH_DEFAULT_PRIORITY_FEE_WEI = 1_500_000_000n;

export interface EthFeeData {
  baseFeePerGasWei: bigint;
  maxPriorityFeePerGasWei: bigint;
  maxFeePerGasWei: bigint;
  gasLimit: bigint;
  estimatedFeeWei: bigint;
  maxFeeWei: bigint;
}

const EthJsonRpcEnvelopeSchema = z.object({
  result: z.unknown().optional(),
  error: z
    .object({
      code: z.number().optional(),
      message: z.string(),
    })
    .optional(),
});

const HexQuantitySchema = z
  .string()
  .regex(HEX_QUANTITY_REGEX, 'expected a 0x-prefixed hex quantity');

const LatestBlockFeeSchema = z.object({
  baseFeePerGas: HexQuantitySchema.optional(),
});

const EthTxHashSchema = z
  .string()
  .regex(ETH_TX_HASH_REGEX, 'expected a 32-byte 0x transaction hash');

async function callEthRpc(method: string, params: readonly unknown[]): Promise<unknown> {
  const res = await fetch(resolveEthRpcUrl(), {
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
    throw new Error(`ETH RPC ${method} failed: ${res.status} ${res.statusText}`);
  }

  const envelope = parseOrThrow(
    EthJsonRpcEnvelopeSchema,
    await res.json(),
    `eth.${method}(ingress)`
  );

  if (envelope.error !== undefined) {
    throw new Error(`ETH RPC ${method} error: ${envelope.error.message}`);
  }
  if (envelope.result === undefined) {
    throw new Error(`ETH RPC ${method} returned no result`);
  }

  return envelope.result;
}

export async function fetchEthNonce(address: string): Promise<number> {
  assertValidAddress('eth', address);
  const raw = await callEthRpc('eth_getTransactionCount', [address, 'pending']);
  const hexNonce = parseOrThrow(HexQuantitySchema, raw, 'eth.fetchNonce(ingress)');
  const nonce = BigInt(hexNonce);
  if (nonce > MAX_SAFE_BIGINT) {
    throw new Error('ETH nonce exceeds safe integer range');
  }
  return Number(nonce);
}

async function fetchPriorityFeeOrGasPrice(): Promise<{
  priorityFeeWei: bigint;
  fallbackGasPriceWei: bigint | null;
}> {
  try {
    const rawTip = await callEthRpc('eth_maxPriorityFeePerGas', []);
    const hexTip = parseOrThrow(HexQuantitySchema, rawTip, 'eth.maxPriorityFeePerGas(ingress)');
    const tip = BigInt(hexTip);
    return {
      priorityFeeWei: tip > 0n ? tip : ETH_DEFAULT_PRIORITY_FEE_WEI,
      fallbackGasPriceWei: null,
    };
  } catch {
    const rawGasPrice = await callEthRpc('eth_gasPrice', []);
    const hexGasPrice = parseOrThrow(HexQuantitySchema, rawGasPrice, 'eth.gasPrice(ingress)');
    const gasPrice = BigInt(hexGasPrice);
    const tip =
      gasPrice > 0n && gasPrice < ETH_DEFAULT_PRIORITY_FEE_WEI
        ? gasPrice
        : ETH_DEFAULT_PRIORITY_FEE_WEI;
    return {
      priorityFeeWei: tip,
      fallbackGasPriceWei: gasPrice,
    };
  }
}

export async function fetchEthFeeData(
  gasLimit: bigint = ETH_TRANSFER_GAS_LIMIT
): Promise<EthFeeData> {
  if (gasLimit <= 0n) {
    throw new Error('ETH gas limit must be positive');
  }

  const [rawBlock, tipInfo] = await Promise.all([
    callEthRpc('eth_getBlockByNumber', ['latest', false]),
    fetchPriorityFeeOrGasPrice(),
  ]);

  const block = parseOrThrow(LatestBlockFeeSchema, rawBlock, 'eth.latestBlock(ingress)');
  let baseFeePerGasWei: bigint;
  if (block.baseFeePerGas !== undefined) {
    baseFeePerGasWei = BigInt(block.baseFeePerGas);
  } else if (tipInfo.fallbackGasPriceWei !== null) {
    baseFeePerGasWei = tipInfo.fallbackGasPriceWei;
  } else {
    const rawGasPrice = await callEthRpc('eth_gasPrice', []);
    const hexGasPrice = parseOrThrow(HexQuantitySchema, rawGasPrice, 'eth.gasPrice(ingress)');
    baseFeePerGasWei = BigInt(hexGasPrice);
  }

  const maxPriorityFeePerGasWei = tipInfo.priorityFeeWei;
  const maxFeePerGasWei = baseFeePerGasWei * 2n + maxPriorityFeePerGasWei;
  const estimatedFeeWei = (baseFeePerGasWei + maxPriorityFeePerGasWei) * gasLimit;
  const maxFeeWei = maxFeePerGasWei * gasLimit;

  return {
    baseFeePerGasWei,
    maxPriorityFeePerGasWei,
    maxFeePerGasWei,
    gasLimit,
    estimatedFeeWei,
    maxFeeWei,
  };
}

/** Broadcast a signed ETH transaction and say what happened; see `BroadcastOutcome`. */
export async function broadcastEthTxOutcome(
  signedTxHex: string
): Promise<BroadcastOutcome<string>> {
  const normalizedHex = signedTxHex.trim();
  if (!EVEN_HEX_0X_REGEX.test(normalizedHex)) {
    throw new Error('Invalid signed ETH transaction hex');
  }

  const res = await postForBroadcast(resolveEthRpcUrl(), {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'eth_sendRawTransaction',
      params: [normalizedHex],
    }),
  });
  if (res.kind === 'network') {
    return { status: 'uncertain', reason: `ETH broadcast: ${res.reason}`, signed: normalizedHex };
  }
  if (!res.ok) {
    const reason = `ETH RPC eth_sendRawTransaction failed: ${res.status} ${res.statusText}`;
    return isUncertainHttpStatus(res.status)
      ? { status: 'uncertain', reason, signed: normalizedHex }
      : { status: 'rejected', reason, httpStatus: res.status };
  }

  let body: unknown;
  try {
    body = JSON.parse(res.text);
  } catch {
    return {
      status: 'uncertain',
      reason: 'eth.broadcastTx(ingress) failed validation: not JSON',
      signed: normalizedHex,
    };
  }
  const envelope = EthJsonRpcEnvelopeSchema.safeParse(body);
  if (!envelope.success) {
    return {
      status: 'uncertain',
      reason: `eth.broadcastTx(ingress) failed validation: ${envelope.error.message}`,
      signed: normalizedHex,
    };
  }
  if (envelope.data.error !== undefined) {
    const reason = `ETH RPC eth_sendRawTransaction error: ${envelope.data.error.message}`;
    return ALREADY_KNOWN_PATTERN.test(envelope.data.error.message)
      ? { status: 'uncertain', reason, signed: normalizedHex }
      : { status: 'rejected', reason };
  }
  const parsed = EthTxHashSchema.safeParse(envelope.data.result);
  if (!parsed.success) {
    return {
      status: 'uncertain',
      reason: `eth.broadcastTx(ingress) failed validation: ${parsed.error.message}`,
      signed: normalizedHex,
    };
  }
  return { status: 'accepted', txid: parsed.data.toLowerCase() };
}

export async function broadcastEthTx(signedTxHex: string): Promise<{ txid: string }> {
  return unwrapBroadcastOutcome(await broadcastEthTxOutcome(signedTxHex));
}
