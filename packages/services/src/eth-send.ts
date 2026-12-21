import { keccak256 } from 'viem';
import { z } from 'zod';

import { assertValidAddress } from './address-guard.js';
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
import { resolveEthRpcUrl } from './eth-rpc.js';
import { maxEthSend } from './max-send.js';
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

const EthCodeSchema = z.string().regex(/^0x(?:[0-9a-fA-F]{2})*$/, 'expected 0x-prefixed code');

const EthKnownTxSchema = z.object({ hash: z.string() });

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

/** Margin on `eth_estimateGas`: 20% covers state changes between estimate and inclusion. */
export const ETH_GAS_ESTIMATE_MARGIN_BPS = 2_000n;

/** A plain value transfer, even to a contract wallet, never needs more than this. */
export const ETH_MAX_TRANSFER_GAS_LIMIT = 500_000n;

/**
 * How far the network fee may rise between quote and signing (20%) before the
 * send stops and asks for a fresh quote.
 */
export const ETH_FEE_QUOTE_TOLERANCE_BPS = 2_000n;

const BPS = 10_000n;

export interface EthSendQuote {
  chainId: number;
  from: string;
  to: string;
  amountWei: bigint;
  gasLimit: bigint;
  baseFeePerGasWei: bigint;
  maxFeePerGasWei: bigint;
  maxPriorityFeePerGasWei: bigint;
  /** Likely fee at the current base fee. */
  estimatedFeeWei: bigint;
  /** Most the fee can be: gasLimit x maxFeePerGas. */
  maxFeeWei: bigint;
  /** amount + maxFee: the most this send can take from the account. */
  totalMaxDebitWei: bigint;
}

export interface EthSignableFeeParams {
  chainId: number;
  gasLimit: bigint;
  maxFeePerGasWei: bigint;
  maxPriorityFeePerGasWei: bigint;
}

export class EthFeeAboveQuoteError extends Error {
  readonly quotedMaxFeePerGasWei: bigint;
  readonly currentMaxFeePerGasWei: bigint;

  constructor(quoted: bigint, current: bigint) {
    super('The network fee rose past the fee you approved. Review the new fee and try again.');
    this.name = 'EthFeeAboveQuoteError';
    this.quotedMaxFeePerGasWei = quoted;
    this.currentMaxFeePerGasWei = current;
  }
}

function toHexQuantity(value: bigint): string {
  return `0x${value.toString(16)}`;
}

export async function fetchEthChainId(): Promise<number> {
  const raw = await callEthRpc('eth_chainId', []);
  const chainId = BigInt(parseOrThrow(HexQuantitySchema, raw, 'eth.chainId(ingress)'));
  if (chainId > MAX_SAFE_BIGINT) throw new Error('ETH chain ID exceeds safe integer range');
  return Number(chainId);
}

/** Refuse to go on when the RPC serves a different chain than the one being signed for. */
export async function assertEthChainId(expected: number = ETH_MAINNET_CHAIN_ID): Promise<number> {
  const actual = await fetchEthChainId();
  if (actual !== expected) {
    throw new Error(`ETH RPC is on chain ${actual}, expected chain ${expected}. Send stopped.`);
  }
  return actual;
}

/**
 * Gas for a native transfer. A recipient with no code (`eth_getCode` = `0x`)
 * is an ordinary account and needs exactly 21,000. A contract recipient, such
 * as a smart wallet, runs code on receipt, so the RPC estimate plus a 20%
 * margin is used, capped at 500,000.
 */
export async function estimateEthTransferGas(params: {
  from: string;
  to: string;
  amountWei: bigint;
}): Promise<bigint> {
  assertValidAddress('eth', params.from);
  assertValidAddress('eth', params.to);
  if (!(await ethRecipientHasCode(params.to))) return ETH_TRANSFER_GAS_LIMIT;
  return estimateEthContractTransferGas(params);
}

/** Whether the address holds contract code, so a transfer to it runs code. */
async function ethRecipientHasCode(to: string): Promise<boolean> {
  const rawCode = await callEthRpc('eth_getCode', [to, 'latest']);
  const code = parseOrThrow(EthCodeSchema, rawCode, 'eth.getCode(ingress)');
  return code !== '0x';
}

/** The RPC estimate for a transfer to a contract, plus the margin, within the cap. */
async function estimateEthContractTransferGas(params: {
  from: string;
  to: string;
  amountWei: bigint;
}): Promise<bigint> {
  const rawGas = await callEthRpc('eth_estimateGas', [
    { from: params.from, to: params.to, value: toHexQuantity(params.amountWei) },
  ]);
  const estimate = BigInt(parseOrThrow(HexQuantitySchema, rawGas, 'eth.estimateGas(ingress)'));
  const withMargin = (estimate * (BPS + ETH_GAS_ESTIMATE_MARGIN_BPS) + BPS - 1n) / BPS;
  if (withMargin > ETH_MAX_TRANSFER_GAS_LIMIT) {
    throw new Error('This recipient needs more gas than a transfer should; send stopped.');
  }
  return withMargin < ETH_TRANSFER_GAS_LIMIT ? ETH_TRANSFER_GAS_LIMIT : withMargin;
}

/** Everything the app shows before signing: gas limit, max fee and total debit. */
export async function quoteEthSend(params: {
  from: string;
  to: string;
  amountWei: bigint;
  expectedChainId?: number;
}): Promise<EthSendQuote> {
  if (params.amountWei <= 0n) throw new Error('ETH send amount must be positive');
  const chainId = await assertEthChainId(params.expectedChainId ?? ETH_MAINNET_CHAIN_ID);
  const gasLimit = await estimateEthTransferGas(params);
  const fee = await fetchEthFeeData(gasLimit);
  return {
    chainId,
    from: params.from,
    to: params.to,
    amountWei: params.amountWei,
    gasLimit,
    baseFeePerGasWei: fee.baseFeePerGasWei,
    maxFeePerGasWei: fee.maxFeePerGasWei,
    maxPriorityFeePerGasWei: fee.maxPriorityFeePerGasWei,
    estimatedFeeWei: fee.estimatedFeeWei,
    maxFeeWei: fee.maxFeeWei,
    totalMaxDebitWei: params.amountWei + fee.maxFeeWei,
  };
}

/** Balance in wei at the latest block, from the same RPC the fee and the broadcast use. */
export async function fetchEthBalanceWei(address: string): Promise<bigint> {
  assertValidAddress('eth', address);
  const raw = await callEthRpc('eth_getBalance', [address, 'latest']);
  return BigInt(parseOrThrow(HexQuantitySchema, raw, 'eth.getBalance(ingress)'));
}

/** Why Max is refused while an earlier ETH send is unconfirmed. */
export const ETH_MAX_PENDING_MESSAGE =
  'An earlier ETH send from this wallet is still pending, so its amount and fee are not yet out of the balance. Wait for it to confirm, then use Max.';

/** Whether the address has a transaction in the mempool: its pending nonce is past its latest. */
export async function hasPendingEthTransaction(address: string): Promise<boolean> {
  assertValidAddress('eth', address);
  const [rawPending, rawLatest] = await Promise.all([
    callEthRpc('eth_getTransactionCount', [address, 'pending']),
    callEthRpc('eth_getTransactionCount', [address, 'latest']),
  ]);
  const pending = BigInt(parseOrThrow(HexQuantitySchema, rawPending, 'eth.pendingNonce(ingress)'));
  const latest = BigInt(parseOrThrow(HexQuantitySchema, rawLatest, 'eth.latestNonce(ingress)'));
  return pending > latest;
}

/**
 * How many times Max re-estimates a contract recipient's gas with the amount
 * that gas leaves. Each round lowers the amount, so gas that grows with the
 * value settles quickly; one that has not settled by then is refused.
 */
export const ETH_MAX_GAS_ROUNDS = 4;

/** Why Max is refused when a contract recipient's gas keeps rising with the amount. */
export const ETH_MAX_GAS_UNSETTLED_MESSAGE =
  'This recipient needs more gas each time the amount is recalculated, so Max cannot settle on an amount. Enter an amount instead.';

/**
 * Quote for sending the whole balance: the amount is the balance minus the
 * most the fee can be (gas limit x max fee per gas), so the quote's most
 * total debit equals the balance and any fee below the cap stays in the
 * account. An ordinary account recipient needs exactly 21,000 gas. A contract
 * recipient's gas is estimated with the amount Max would send, because the
 * contract may refuse a small value and its gas may depend on the value: the
 * gas sets the fee reserve, the reserve sets the amount, and the amount is
 * estimated again until the gas limit covers it. Refused while the sender has
 * a pending transaction, whose amount and fee the latest balance does not yet
 * count.
 */
export async function quoteEthMaxSend(params: {
  from: string;
  to: string;
  expectedChainId?: number;
}): Promise<EthSendQuote> {
  assertValidAddress('eth', params.from);
  assertValidAddress('eth', params.to);
  const chainId = await assertEthChainId(params.expectedChainId ?? ETH_MAINNET_CHAIN_ID);
  if (await hasPendingEthTransaction(params.from)) throw new Error(ETH_MAX_PENDING_MESSAGE);
  const [balanceWei, isContract, fee] = await Promise.all([
    fetchEthBalanceWei(params.from),
    ethRecipientHasCode(params.to),
    fetchEthFeeData(ETH_TRANSFER_GAS_LIMIT),
  ]);

  const amountFor = (gasLimit: bigint): bigint => {
    const max = maxEthSend({ balanceWei, maxFeeWei: fee.maxFeePerGasWei * gasLimit });
    if (max.status !== 'ok') {
      throw new Error(
        'Not enough ETH to cover the most the network fee can be, so there is nothing to send.'
      );
    }
    return max.amount;
  };

  // Start from the least gas any transfer needs; a contract only adds to it.
  let gasLimit = ETH_TRANSFER_GAS_LIMIT;
  let amountWei = amountFor(gasLimit);
  if (isContract) {
    let settled = false;
    for (let round = 0; round < ETH_MAX_GAS_ROUNDS && !settled; round += 1) {
      const needed = await estimateEthContractTransferGas({
        from: params.from,
        to: params.to,
        amountWei,
      });
      if (needed <= gasLimit) {
        settled = true;
      } else {
        gasLimit = needed;
        amountWei = amountFor(gasLimit);
      }
    }
    if (!settled) throw new Error(ETH_MAX_GAS_UNSETTLED_MESSAGE);
  }

  const maxFeeWei = fee.maxFeePerGasWei * gasLimit;
  return {
    chainId,
    from: params.from,
    to: params.to,
    amountWei,
    gasLimit,
    baseFeePerGasWei: fee.baseFeePerGasWei,
    maxFeePerGasWei: fee.maxFeePerGasWei,
    maxPriorityFeePerGasWei: fee.maxPriorityFeePerGasWei,
    estimatedFeeWei: (fee.baseFeePerGasWei + fee.maxPriorityFeePerGasWei) * gasLimit,
    maxFeeWei,
    totalMaxDebitWei: amountWei + maxFeeWei,
  };
}

/**
 * Re-check chain and fee just before signing. Returns the quoted fee fields
 * to sign with, so the signed fee never exceeds what the user approved. Throws
 * `EthFeeAboveQuoteError` when the fresh max fee per gas is more than the
 * tolerance (20% by default) above the quote, or when the current base fee
 * plus tip no longer fits under the quoted cap.
 */
export async function prepareEthSendFromQuote(
  quote: EthSendQuote,
  toleranceBps: bigint = ETH_FEE_QUOTE_TOLERANCE_BPS
): Promise<EthSignableFeeParams> {
  await assertEthChainId(quote.chainId);
  const fresh = await fetchEthFeeData(quote.gasLimit);
  const ceiling = (quote.maxFeePerGasWei * (BPS + toleranceBps)) / BPS;
  if (
    fresh.maxFeePerGasWei > ceiling ||
    fresh.baseFeePerGasWei + fresh.maxPriorityFeePerGasWei > quote.maxFeePerGasWei
  ) {
    throw new EthFeeAboveQuoteError(quote.maxFeePerGasWei, fresh.maxFeePerGasWei);
  }
  return {
    chainId: quote.chainId,
    gasLimit: quote.gasLimit,
    maxFeePerGasWei: quote.maxFeePerGasWei,
    maxPriorityFeePerGasWei: quote.maxPriorityFeePerGasWei,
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
      ? { status: 'accepted', txid: ethTxHashOf(normalizedHex) }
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

function ethTxHashOf(signedTxHex: string): string {
  return keccak256(`0x${signedTxHex.slice(2)}`).toLowerCase();
}

/**
 * Send the same signed ETH transaction again after an uncertain result. A
 * repeat that already landed is refused with "nonce too low", so a refusal is
 * never final here: the hash is looked up, and a transaction the node knows
 * counts as accepted. Anything else is uncertain, so the app never signs a
 * second payment.
 */
export async function rebroadcastEthTxOutcome(
  signedTxHex: string
): Promise<RebroadcastOutcome<string>> {
  const outcome = await broadcastEthTxOutcome(signedTxHex);
  if (outcome.status !== 'rejected') return outcome;
  const normalizedHex = signedTxHex.trim();
  const txid = ethTxHashOf(normalizedHex);
  const res = await postForBroadcast(resolveEthRpcUrl(), {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'eth_getTransactionByHash',
      params: [txid],
    }),
  });
  if (res.kind === 'response' && res.ok) {
    const envelope = EthJsonRpcEnvelopeSchema.safeParse(parseJsonText(res.text));
    if (envelope.success && EthKnownTxSchema.safeParse(envelope.data.result).success) {
      return { status: 'accepted', txid };
    }
  }
  return toRebroadcastOutcome(outcome, normalizedHex);
}

export async function broadcastEthTx(signedTxHex: string): Promise<{ txid: string }> {
  return unwrapBroadcastOutcome(await broadcastEthTxOutcome(signedTxHex));
}
