import { z } from 'zod';

import { assertValidAddress } from './address-guard.js';
import { parseOrThrow } from './validate.js';

export const SUI_PUBLIC_RPC_URL = 'https://fullnode.mainnet.sui.io';

const SUI_COIN_TYPE = '0x2::sui::SUI';
const SUI_OBJECT_ID_REGEX = /^0x[0-9a-fA-F]{1,64}$/;
const DECIMAL_UINT_REGEX = /^\d+$/;
const BASE64_REGEX = /^[A-Za-z0-9+/]+={0,2}$/;
const SUI_DIGEST_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,64}$/;

/** Conservative gas budget ceiling for a native SUI transfer (0.01 SUI). */
export const SUI_DEFAULT_GAS_BUDGET_MIST = 10_000_000n;

/** Minimum estimated fee floor for a native SUI transfer (0.002 SUI). */
export const SUI_MIN_TRANSFER_FEE_MIST = 2_000_000n;

const SUI_TRANSFER_GAS_UNITS = 2_000n;

export interface SuiCoinObject {
  coinObjectId: string;
  version: string;
  digest: string;
  balanceMist: bigint;
}

export interface SuiFeeEstimate {
  referenceGasPriceMist: bigint;
  estimatedFeeMist: bigint;
  gasBudgetMist: bigint;
}

export interface BuildSuiTransferParams {
  sender: string;
  recipient: string;
  amountMist: bigint;
  gasBudgetMist?: bigint;
}

export interface BuiltSuiTransfer {
  txBytesBase64: string;
  gasBudgetMist: bigint;
}

export interface BroadcastSuiTxParams {
  txBytesBase64: string;
  signatureBase64: string;
}

const SuiJsonRpcEnvelopeSchema = z.object({
  result: z.unknown().optional(),
  error: z
    .object({
      code: z.number().optional(),
      message: z.string(),
    })
    .optional(),
});

const SuiCoinSchema = z.object({
  coinObjectId: z.string().regex(SUI_OBJECT_ID_REGEX, 'expected a Sui object ID'),
  version: z.string().min(1),
  digest: z.string().min(1),
  balance: z.string().regex(DECIMAL_UINT_REGEX, 'expected a non-negative integer MIST string'),
});

const SuiGetCoinsResultSchema = z.object({
  data: z.array(SuiCoinSchema),
});

const SuiRefGasPriceSchema = z
  .string()
  .regex(DECIMAL_UINT_REGEX, 'expected a non-negative integer gas price');

const SuiUnsignedTxResultSchema = z.object({
  txBytes: z.string().regex(BASE64_REGEX, 'expected base64 Sui txBytes'),
});

const SuiExecuteResultSchema = z.object({
  digest: z.string().regex(SUI_DIGEST_REGEX, 'expected a base58 Sui transaction digest'),
  effects: z
    .object({
      status: z.object({
        status: z.string(),
        error: z.string().optional(),
      }),
    })
    .optional(),
});

function isValidBase64(value: string): boolean {
  return value.length > 0 && value.length % 4 === 0 && BASE64_REGEX.test(value);
}

async function callSuiRpc(method: string, params: readonly unknown[]): Promise<unknown> {
  const res = await fetch(SUI_PUBLIC_RPC_URL, {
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
    throw new Error(`SUI RPC ${method} failed: ${res.status} ${res.statusText}`);
  }

  const envelope = parseOrThrow(
    SuiJsonRpcEnvelopeSchema,
    await res.json(),
    `sui.${method}(ingress)`
  );

  if (envelope.error !== undefined) {
    throw new Error(`SUI RPC ${method} error: ${envelope.error.message}`);
  }
  if (envelope.result === undefined) {
    throw new Error(`SUI RPC ${method} returned no result`);
  }

  return envelope.result;
}

export async function fetchSuiGasCoins(address: string): Promise<SuiCoinObject[]> {
  assertValidAddress('sui', address);
  const raw = await callSuiRpc('suix_getCoins', [address, SUI_COIN_TYPE, null, 50]);
  const data = parseOrThrow(SuiGetCoinsResultSchema, raw, 'sui.fetchGasCoins(ingress)');
  return data.data.map((coin) => ({
    coinObjectId: coin.coinObjectId,
    version: coin.version,
    digest: coin.digest,
    balanceMist: BigInt(coin.balance),
  }));
}

export async function estimateSuiTransferFee(): Promise<SuiFeeEstimate> {
  const raw = await callSuiRpc('suix_getReferenceGasPrice', []);
  const rawPrice = parseOrThrow(SuiRefGasPriceSchema, raw, 'sui.referenceGasPrice(ingress)');
  const referenceGasPriceMist = BigInt(rawPrice);
  const computed = referenceGasPriceMist * SUI_TRANSFER_GAS_UNITS;
  const estimatedFeeMist =
    computed > SUI_MIN_TRANSFER_FEE_MIST ? computed : SUI_MIN_TRANSFER_FEE_MIST;
  const doubleEstimate = estimatedFeeMist * 2n;
  const gasBudgetMist =
    doubleEstimate > SUI_DEFAULT_GAS_BUDGET_MIST ? doubleEstimate : SUI_DEFAULT_GAS_BUDGET_MIST;

  return {
    referenceGasPriceMist,
    estimatedFeeMist,
    gasBudgetMist,
  };
}

function selectSuiCoins(coins: readonly SuiCoinObject[], requiredMist: bigint): string[] {
  const sorted = [...coins]
    .filter((coin) => coin.balanceMist > 0n)
    .sort((a, b) => {
      if (b.balanceMist > a.balanceMist) return 1;
      if (b.balanceMist < a.balanceMist) return -1;
      return 0;
    });

  const selected: string[] = [];
  let total = 0n;
  for (const coin of sorted) {
    selected.push(coin.coinObjectId);
    total += coin.balanceMist;
    if (total >= requiredMist) {
      return selected;
    }
  }

  throw new Error('Insufficient SUI balance to cover transfer amount and gas budget');
}

export async function buildSuiTransferTxBytes(
  params: BuildSuiTransferParams
): Promise<BuiltSuiTransfer> {
  assertValidAddress('sui', params.sender);
  assertValidAddress('sui', params.recipient);
  if (params.amountMist <= 0n) {
    throw new Error('SUI transfer amount must be positive');
  }
  const gasBudgetMist = params.gasBudgetMist ?? SUI_DEFAULT_GAS_BUDGET_MIST;
  if (gasBudgetMist <= 0n) {
    throw new Error('SUI gas budget must be positive');
  }

  const coins = await fetchSuiGasCoins(params.sender);
  const inputCoinIds = selectSuiCoins(coins, params.amountMist + gasBudgetMist);

  const raw = await callSuiRpc('unsafe_paySui', [
    params.sender,
    inputCoinIds,
    [params.recipient],
    [params.amountMist.toString()],
    gasBudgetMist.toString(),
  ]);

  const built = parseOrThrow(SuiUnsignedTxResultSchema, raw, 'sui.buildTransferTxBytes(ingress)');
  if (!isValidBase64(built.txBytes)) {
    throw new Error('SUI RPC returned invalid base64 transaction bytes');
  }

  return {
    txBytesBase64: built.txBytes,
    gasBudgetMist,
  };
}

export async function broadcastSuiTx(params: BroadcastSuiTxParams): Promise<{ txid: string }> {
  const txBytesBase64 = params.txBytesBase64.trim();
  const signatureBase64 = params.signatureBase64.trim();
  if (!isValidBase64(txBytesBase64)) {
    throw new Error('Invalid SUI transaction bytes base64');
  }
  if (!isValidBase64(signatureBase64)) {
    throw new Error('Invalid SUI signature base64');
  }

  const raw = await callSuiRpc('sui_executeTransactionBlock', [
    txBytesBase64,
    [signatureBase64],
    { showEffects: true },
    'WaitForLocalExecution',
  ]);

  const parsed = parseOrThrow(SuiExecuteResultSchema, raw, 'sui.broadcastTx(ingress)');
  if (parsed.effects !== undefined && parsed.effects.status.status !== 'success') {
    const detail = parsed.effects.status.error ?? parsed.effects.status.status;
    throw new Error(`SUI transaction execution failed: ${detail}`);
  }

  return { txid: parsed.digest };
}
