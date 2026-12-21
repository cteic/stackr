import { base64 } from '@scure/base';
import { z } from 'zod';

import { assertValidAddress } from './address-guard.js';
import {
  BROADCAST_TIMEOUT_MS,
  postForBroadcast,
  toRebroadcastOutcome,
  unwrapBroadcastOutcome,
  type BroadcastOutcome,
  type RebroadcastOutcome,
} from './broadcast-outcome.js';
import {
  encodeSuiTransferTransactionData,
  verifySuiTransferTransactionData,
} from './sui-transaction-data.js';
import { parseOrThrow } from './validate.js';

/**
 * Sui retired JSON-RPC on its public full nodes (every method now answers
 * "Method not found"), so reads and execution go through the public GraphQL
 * endpoint and the transfer is built locally.
 */
export const SUI_GRAPHQL_URL = 'https://graphql.mainnet.sui.io/graphql';

/** @deprecated Public JSON-RPC is retired; kept so existing imports compile. */
export const SUI_PUBLIC_RPC_URL = 'https://fullnode.mainnet.sui.io';

const SUI_COIN_OBJECT_TYPE = '0x2::coin::Coin<0x2::sui::SUI>';
const SUI_OBJECT_ID_REGEX = /^0x[0-9a-fA-F]{1,64}$/;
const DECIMAL_UINT_REGEX = /^\d+$/;
const BASE64_REGEX = /^[A-Za-z0-9+/]+={0,2}$/;
const SUI_DIGEST_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,64}$/;
/** 50 coins a page, 5 pages: 250 coins, inside Sui's 256-coin gas payment cap. */
const SUI_COIN_PAGE_SIZE = 50;
const SUI_MAX_COIN_PAGES = 5;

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
  /** Reference gas price from `estimateSuiTransferFee`; fetched when left out. */
  gasPriceMist?: bigint;
}

export interface BuiltSuiTransfer {
  txBytesBase64: string;
  gasBudgetMist: bigint;
}

export interface BroadcastSuiTxParams {
  txBytesBase64: string;
  signatureBase64: string;
}

const GraphQlErrorSchema = z.object({
  message: z.string(),
  extensions: z.object({ code: z.string().optional() }).optional(),
});

const GraphQlEnvelopeSchema = z.object({
  data: z.unknown().optional(),
  errors: z.array(GraphQlErrorSchema).optional(),
});

const SuiCoinPageSchema = z.object({
  address: z
    .object({
      objects: z.object({
        pageInfo: z.object({
          hasNextPage: z.boolean(),
          endCursor: z.string().nullable(),
        }),
        nodes: z.array(
          z.object({
            address: z.string().regex(SUI_OBJECT_ID_REGEX, 'expected a Sui object ID'),
            version: z.number().int().nonnegative(),
            digest: z.string().regex(SUI_DIGEST_REGEX, 'expected a base58 object digest'),
            contents: z.object({
              json: z.object({
                balance: z.string().regex(DECIMAL_UINT_REGEX, 'expected an integer MIST string'),
              }),
            }),
          })
        ),
      }),
    })
    .nullable(),
});

const SuiGasPriceSchema = z.object({
  epoch: z.object({
    referenceGasPrice: z.string().regex(DECIMAL_UINT_REGEX, 'expected an integer gas price'),
  }),
});

const SuiExecuteResultSchema = z.object({
  executeTransaction: z.object({
    effects: z.object({
      digest: z.string().regex(SUI_DIGEST_REGEX, 'expected a base58 Sui transaction digest'),
      status: z.string(),
      executionError: z.object({ message: z.string() }).nullable().optional(),
    }),
  }),
});

const COINS_QUERY = `query ($owner: SuiAddress!, $after: String) {
  address(address: $owner) {
    objects(first: ${SUI_COIN_PAGE_SIZE}, after: $after, filter: { type: "${SUI_COIN_OBJECT_TYPE}" }) {
      pageInfo { hasNextPage endCursor }
      nodes { address version digest contents { json } }
    }
  }
}`;

const GAS_PRICE_QUERY = '{ epoch { referenceGasPrice } }';

const EXECUTE_MUTATION = `mutation ($tx: Base64!, $sigs: [Base64!]!) {
  executeTransaction(transactionDataBcs: $tx, signatures: $sigs) {
    effects { digest status executionError { message } }
  }
}`;

function isValidBase64(value: string): boolean {
  return value.length > 0 && value.length % 4 === 0 && BASE64_REGEX.test(value);
}

async function callSuiGraphQl(
  query: string,
  variables: Record<string, unknown>,
  context: string
): Promise<unknown> {
  const res = await fetch(SUI_GRAPHQL_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) {
    throw new Error(`SUI GraphQL ${context} failed: ${res.status} ${res.statusText}`);
  }
  const envelope = parseOrThrow(GraphQlEnvelopeSchema, await res.json(), `sui.${context}(ingress)`);
  const [firstError] = envelope.errors ?? [];
  if (firstError !== undefined) {
    throw new Error(`SUI GraphQL ${context} error: ${firstError.message}`);
  }
  if (envelope.data === undefined || envelope.data === null) {
    throw new Error(`SUI GraphQL ${context} returned no data`);
  }
  return envelope.data;
}

function normalizeSuiObjectId(id: string): string {
  return `0x${id.slice(2).toLowerCase().padStart(64, '0')}`;
}

export async function fetchSuiGasCoins(address: string): Promise<SuiCoinObject[]> {
  assertValidAddress('sui', address);
  const coins: SuiCoinObject[] = [];
  let after: string | null = null;
  for (let page = 0; page < SUI_MAX_COIN_PAGES; page += 1) {
    const raw = await callSuiGraphQl(COINS_QUERY, { owner: address, after }, 'fetchGasCoins');
    const data = parseOrThrow(SuiCoinPageSchema, raw, 'sui.fetchGasCoins(ingress)');
    if (data.address === null) return coins;
    for (const node of data.address.objects.nodes) {
      coins.push({
        coinObjectId: normalizeSuiObjectId(node.address),
        version: String(node.version),
        digest: node.digest,
        balanceMist: BigInt(node.contents.json.balance),
      });
    }
    const { hasNextPage, endCursor } = data.address.objects.pageInfo;
    if (!hasNextPage || endCursor === null) return coins;
    after = endCursor;
  }
  return coins;
}

export async function fetchSuiReferenceGasPrice(): Promise<bigint> {
  const raw = await callSuiGraphQl(GAS_PRICE_QUERY, {}, 'referenceGasPrice');
  const data = parseOrThrow(SuiGasPriceSchema, raw, 'sui.referenceGasPrice(ingress)');
  return BigInt(data.epoch.referenceGasPrice);
}

export async function estimateSuiTransferFee(): Promise<SuiFeeEstimate> {
  return feeFromGasPrice(await fetchSuiReferenceGasPrice());
}

function feeFromGasPrice(referenceGasPriceMist: bigint): SuiFeeEstimate {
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

/** Margin on a dry run's computation plus storage cost: 50%. */
export const SUI_DRY_RUN_GAS_MARGIN_BPS = 5_000n;

const BPS = 10_000n;

const SuiGasSummarySchema = z.object({
  computationCost: z.union([z.number().int().nonnegative(), z.string().regex(DECIMAL_UINT_REGEX)]),
  storageCost: z.union([z.number().int().nonnegative(), z.string().regex(DECIMAL_UINT_REGEX)]),
  storageRebate: z.union([z.number().int().nonnegative(), z.string().regex(DECIMAL_UINT_REGEX)]),
});

const SuiSimulateResultSchema = z.object({
  simulateTransaction: z.object({
    effects: z.object({
      status: z.string(),
      gasEffects: z.object({ gasSummary: SuiGasSummarySchema }),
    }),
  }),
});

const SIMULATE_QUERY = `query ($tx: JSON!) {
  simulateTransaction(transaction: $tx) {
    effects { status gasEffects { gasSummary { computationCost storageCost storageRebate } } }
  }
}`;

export interface SuiGasSummary {
  computationCostMist: bigint;
  storageCostMist: bigint;
  storageRebateMist: bigint;
}

/**
 * Storage cost of a plain SUI transfer: the new coin plus the rewritten gas
 * coin, 1,976,000 MIST at the mainnet storage price of 76 (measured with a
 * dry run on 2026-12-20).
 */
export const SUI_TRANSFER_STORAGE_COST_MIST = 1_976_000n;

/** Computation units Sui charges a plain transfer: its smallest bucket. */
const SUI_TRANSFER_COMPUTATION_UNITS = 1_000n;

/**
 * Lowest budget a transfer quote may carry: a plain transfer's computation
 * plus storage, with the dry-run margin, and never under the reference gas
 * price times the transfer's gas units. About 0.0041 SUI at a 750 MIST gas
 * price, against the old 0.01 SUI floor. A dry run that under-reports cannot
 * push the budget below what a transfer really costs.
 */
export function suiTransferBudgetFloor(
  referenceGasPriceMist: bigint,
  marginBps: bigint = SUI_DRY_RUN_GAS_MARGIN_BPS
): bigint {
  const plain =
    referenceGasPriceMist * SUI_TRANSFER_COMPUTATION_UNITS + SUI_TRANSFER_STORAGE_COST_MIST;
  const withMargin = (plain * (BPS + marginBps) + BPS - 1n) / BPS;
  const units = referenceGasPriceMist * SUI_TRANSFER_GAS_UNITS;
  return withMargin > units ? withMargin : units;
}

/**
 * Gas budget and likely fee from a dry run's gas summary. Sui charges
 * computation plus storage against the budget before the storage rebate is
 * paid back, so the budget is that sum plus the margin, rounded up, and never
 * under `suiTransferBudgetFloor`. The likely fee is the net charge, and at
 * least the computation cost.
 */
export function suiFeeFromGasSummary(
  summary: SuiGasSummary,
  referenceGasPriceMist: bigint,
  marginBps: bigint = SUI_DRY_RUN_GAS_MARGIN_BPS
): SuiFeeEstimate {
  const charged = summary.computationCostMist + summary.storageCostMist;
  const withMargin = (charged * (BPS + marginBps) + BPS - 1n) / BPS;
  const floor = suiTransferBudgetFloor(referenceGasPriceMist, marginBps);
  const gasBudgetMist = withMargin > floor ? withMargin : floor;
  const net = charged - summary.storageRebateMist;
  const estimatedFeeMist = net > summary.computationCostMist ? net : summary.computationCostMist;
  return { referenceGasPriceMist, estimatedFeeMist, gasBudgetMist };
}

async function simulateSuiGas(txBytesBase64: string): Promise<SuiGasSummary> {
  let raw: unknown;
  try {
    raw = await callSuiGraphQl(
      SIMULATE_QUERY,
      { tx: { bcs: { value: txBytesBase64 } } },
      'simulateTransaction'
    );
  } catch (err) {
    throw new SuiDryRunError('unavailable', err instanceof Error ? err.message : String(err));
  }
  const parsed = SuiSimulateResultSchema.safeParse(raw);
  if (!parsed.success) {
    throw new SuiDryRunError(
      'schema-mismatch',
      `sui.simulateTransaction(ingress) failed validation: ${parsed.error.message}`
    );
  }
  const { status, gasEffects } = parsed.data.simulateTransaction.effects;
  if (status !== 'SUCCESS') {
    throw new SuiDryRunError('dry-run-failed', `SUI dry run did not succeed: ${status}`);
  }
  return {
    computationCostMist: BigInt(gasEffects.gasSummary.computationCost),
    storageCostMist: BigInt(gasEffects.gasSummary.storageCost),
    storageRebateMist: BigInt(gasEffects.gasSummary.storageRebate),
  };
}

export type SuiDryRunFallbackReason =
  /** The coins cannot cover a provisional budget, so there was nothing to dry-run. */
  | 'not-run'
  /** The dry run's reply did not match the expected schema: the API changed. */
  | 'schema-mismatch'
  /** The dry run ran and the transfer would fail. */
  | 'dry-run-failed'
  /** Network, HTTP or GraphQL error. */
  | 'unavailable';

export type SuiTransferQuote = {
  fee: SuiFeeEstimate;
  /** Sum of the sender's SUI coins that can pay gas (up to 250 coins). */
  totalMist: bigint;
} & (
  | { feeSource: 'dry-run' }
  | { feeSource: 'fallback'; fallbackReason: SuiDryRunFallbackReason; fallbackDetail: string }
);

class SuiDryRunError extends Error {
  readonly reason: SuiDryRunFallbackReason;

  constructor(reason: SuiDryRunFallbackReason, message: string) {
    super(message);
    this.name = 'SuiDryRunError';
    this.reason = reason;
  }
}

/**
 * Fee for one transfer, sized from a dry run of the transfer itself: the
 * sender's real coins, the reference gas price and a provisional budget. With
 * `amountMist: 'max'` the dry run spends every coin, as the max send will.
 * When the dry run cannot run or fails, falls back to `estimateSuiTransferFee`,
 * whose budget is at least 0.01 SUI, and says why in `fallbackReason`. A
 * reply that no longer matches the schema also logs a warning, so an API
 * change cannot quietly turn every quote into the fallback. The returned
 * budget is the one to sign.
 */
export async function quoteSuiTransferFee(params: {
  sender: string;
  recipient: string;
  amountMist: bigint | 'max';
}): Promise<SuiTransferQuote> {
  assertValidAddress('sui', params.sender);
  assertValidAddress('sui', params.recipient);
  const [coins, referenceGasPriceMist] = await Promise.all([
    fetchSuiGasCoins(params.sender),
    fetchSuiReferenceGasPrice(),
  ]);
  const totalMist = coins.reduce((sum, coin) => sum + coin.balanceMist, 0n);
  const floor = referenceGasPriceMist * SUI_TRANSFER_GAS_UNITS;
  const provisional =
    params.amountMist === 'max'
      ? minBigint(SUI_DEFAULT_GAS_BUDGET_MIST, totalMist / 2n)
      : minBigint(SUI_DEFAULT_GAS_BUDGET_MIST, totalMist - params.amountMist);
  const dryRunAmount = params.amountMist === 'max' ? totalMist - provisional : params.amountMist;

  const fallback = (
    fallbackReason: SuiDryRunFallbackReason,
    fallbackDetail: string
  ): SuiTransferQuote => ({
    fee: feeFromGasPrice(referenceGasPriceMist),
    totalMist,
    feeSource: 'fallback',
    fallbackReason,
    fallbackDetail,
  });
  if (referenceGasPriceMist <= 0n || provisional < floor || dryRunAmount <= 0n) {
    return fallback('not-run', 'The coins cannot cover a provisional gas budget.');
  }
  let built: BuiltSuiTransfer;
  try {
    built = encodeSuiTransfer(
      { sender: params.sender, recipient: params.recipient, amountMist: dryRunAmount },
      coins,
      referenceGasPriceMist,
      provisional
    );
  } catch (err) {
    return fallback('not-run', err instanceof Error ? err.message : String(err));
  }
  try {
    const summary = await simulateSuiGas(built.txBytesBase64);
    return {
      fee: suiFeeFromGasSummary(summary, referenceGasPriceMist),
      totalMist,
      feeSource: 'dry-run',
    };
  } catch (err) {
    if (!(err instanceof SuiDryRunError)) throw err;
    if (err.reason === 'schema-mismatch') {
      console.warn(
        `sui: dry-run reply changed shape, using the fixed fee estimate. ${err.message}`
      );
    }
    return fallback(err.reason, err.message);
  }
}

function minBigint(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}

function selectSuiCoins(coins: readonly SuiCoinObject[], requiredMist: bigint): SuiCoinObject[] {
  const sorted = [...coins]
    .filter((coin) => coin.balanceMist > 0n)
    .sort((a, b) => {
      if (b.balanceMist > a.balanceMist) return 1;
      if (b.balanceMist < a.balanceMist) return -1;
      return 0;
    });

  const selected: SuiCoinObject[] = [];
  let total = 0n;
  for (const coin of sorted) {
    selected.push(coin);
    total += coin.balanceMist;
    if (total >= requiredMist) {
      return selected;
    }
  }

  throw new Error('Insufficient SUI balance to cover transfer amount and gas budget');
}

/**
 * Build the transfer locally from the sender's coins and the reference gas
 * price, then decode the bytes and check sender, recipient, amount and gas
 * budget before they are handed to a signer.
 */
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

  const [coins, gasPriceMist] = await Promise.all([
    fetchSuiGasCoins(params.sender),
    params.gasPriceMist !== undefined
      ? Promise.resolve(params.gasPriceMist)
      : fetchSuiReferenceGasPrice(),
  ]);
  return encodeSuiTransfer(params, coins, gasPriceMist, gasBudgetMist);
}

/** Encode and verify a transfer from coins already read; shared by the build and the dry run. */
function encodeSuiTransfer(
  params: BuildSuiTransferParams,
  coins: readonly SuiCoinObject[],
  gasPriceMist: bigint,
  gasBudgetMist: bigint
): BuiltSuiTransfer {
  if (gasPriceMist <= 0n || gasPriceMist * SUI_TRANSFER_GAS_UNITS > gasBudgetMist) {
    throw new Error('SUI gas price is outside the gas budget for a transfer');
  }
  const inputCoins = selectSuiCoins(coins, params.amountMist + gasBudgetMist);

  const bytes = encodeSuiTransferTransactionData({
    sender: params.sender.toLowerCase(),
    recipient: params.recipient.toLowerCase(),
    amountMist: params.amountMist,
    gasPayment: inputCoins.map((coin) => ({
      objectId: coin.coinObjectId,
      version: BigInt(coin.version),
      digest: coin.digest,
    })),
    gasPriceMist,
    gasBudgetMist,
  });

  verifySuiTransferTransactionData(bytes, {
    sender: params.sender,
    recipient: params.recipient,
    amountMist: params.amountMist,
    gasBudgetMist,
    gasPriceMist,
    gasPaymentObjectIds: inputCoins.map((coin) => coin.coinObjectId),
  });

  return {
    txBytesBase64: base64.encode(bytes),
    gasBudgetMist,
  };
}

/**
 * Execute a signed SUI transaction and say what happened; see
 * `BroadcastOutcome`. An uncertain result carries the tx bytes and the
 * signature, so the same transaction can be executed again.
 */
export async function broadcastSuiTxOutcome(
  params: BroadcastSuiTxParams
): Promise<BroadcastOutcome<BroadcastSuiTxParams>> {
  const txBytesBase64 = params.txBytesBase64.trim();
  const signatureBase64 = params.signatureBase64.trim();
  if (!isValidBase64(txBytesBase64)) {
    throw new Error('Invalid SUI transaction bytes base64');
  }
  if (!isValidBase64(signatureBase64)) {
    throw new Error('Invalid SUI signature base64');
  }
  const signed = { txBytesBase64, signatureBase64 };

  const res = await postForBroadcast(
    SUI_GRAPHQL_URL,
    {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: EXECUTE_MUTATION,
        variables: { tx: txBytesBase64, sigs: [signatureBase64] },
      }),
    },
    BROADCAST_TIMEOUT_MS
  );
  if (res.kind === 'network') {
    return { status: 'uncertain', reason: `SUI broadcast: ${res.reason}`, signed };
  }
  if (!res.ok) {
    const reason = `SUI GraphQL executeTransaction failed: ${res.status} ${res.statusText}`;
    return res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429
      ? { status: 'rejected', reason, httpStatus: res.status }
      : { status: 'uncertain', reason, signed };
  }

  let body: unknown;
  try {
    body = JSON.parse(res.text);
  } catch {
    return { status: 'uncertain', reason: 'sui.broadcastTx(ingress) failed validation', signed };
  }
  const envelope = GraphQlEnvelopeSchema.safeParse(body);
  if (!envelope.success) {
    return { status: 'uncertain', reason: 'sui.broadcastTx(ingress) failed validation', signed };
  }
  const [firstError] = envelope.data.errors ?? [];
  if (firstError !== undefined) {
    const reason = `SUI transaction rejected: ${firstError.message}`;
    // The node checked the input and refused it; any other error code may mean
    // the request never reached a validator.
    return firstError.extensions?.code === 'BAD_USER_INPUT'
      ? { status: 'rejected', reason }
      : { status: 'uncertain', reason, signed };
  }

  const parsed = SuiExecuteResultSchema.safeParse(envelope.data.data);
  if (!parsed.success) {
    return {
      status: 'uncertain',
      reason: `sui.broadcastTx(ingress) failed validation: ${parsed.error.message}`,
      signed,
    };
  }
  const { effects } = parsed.data.executeTransaction;
  if (effects.status !== 'SUCCESS') {
    const detail = effects.executionError?.message ?? effects.status;
    return {
      status: 'rejected',
      reason: `SUI transaction execution failed: ${detail}`,
      txid: effects.digest,
    };
  }
  return { status: 'accepted', txid: effects.digest };
}

/**
 * Execute the same signed SUI transaction again after an uncertain result.
 * Sui returns the stored effects when the digest already ran. A refusal is
 * never final here: a repeat can be refused because its gas coin version was
 * used by the first execution, so it is reported as uncertain and the app
 * never signs a second payment.
 */
export async function rebroadcastSuiTxOutcome(
  params: BroadcastSuiTxParams
): Promise<RebroadcastOutcome<BroadcastSuiTxParams>> {
  const outcome = await broadcastSuiTxOutcome(params);
  return toRebroadcastOutcome(outcome, {
    txBytesBase64: params.txBytesBase64.trim(),
    signatureBase64: params.signatureBase64.trim(),
  });
}

export async function broadcastSuiTx(params: BroadcastSuiTxParams): Promise<{ txid: string }> {
  return unwrapBroadcastOutcome(await broadcastSuiTxOutcome(params));
}
