import {
  isArrayOf,
  isBoolean,
  isOneOf,
  isOptional,
  isRecord,
  isSafeInteger,
  isShape,
  isString,
  type Guard,
  type Shape,
} from '@cteic/go-wasm';

export const networks = ['mainnet', 'testnet', 'signet', 'regtest'] as const;

export type Network = (typeof networks)[number];

export const isNetwork: Guard<Network> = isOneOf(networks);

export const lockStatuses = ['none', 'disabled', 'height', 'passed', 'pending'] as const;

export type LockStatus = (typeof lockStatuses)[number];

export const isLockStatus: Guard<LockStatus> = isOneOf(lockStatuses);

export interface InvoiceFeature {
  bit: number;
  name: string;
  required: boolean;
}

export interface InvoiceSummary {
  network: string;
  amount_msat?: string | undefined;
  description?: string | undefined;
  description_hash?: string | undefined;
  payment_hash: string;
  payee: string;
  created_at: string;
  expiry_seconds: number;
  expires_at: string;
  expired: boolean;
  min_final_cltv_delta: number;
  fallback_address?: string | undefined;
  route_hints: number;
  blinded_paths: number;
  features: InvoiceFeature[];
}

export interface TransactionInput {
  outpoint: string;
  sequence: number;
  signals_rbf: boolean;
  relative_lock?: string | undefined;
  witness_items: number;
  coinbase: boolean;
}

export interface TransactionOutput {
  value_sats: string;
  script_hex: string;
  script_type: string;
  address?: string | undefined;
}

export interface TransactionSummary {
  network: string;
  txid: string;
  wtxid: string;
  version: number;
  locktime: number;
  locktime_meaning: string;
  locktime_status: LockStatus;
  coinbase: boolean;
  segwit: boolean;
  size_bytes: number;
  stripped_bytes: number;
  weight: number;
  vsize: number;
  signals_rbf: boolean;
  inputs: TransactionInput[];
  outputs: TransactionOutput[];
  total_out_sats: string;
}

export interface InvoiceResult {
  kind: 'invoice';
  headline: string;
  invoice: InvoiceSummary;
  transaction?: undefined;
}

export interface TransactionResult {
  kind: 'transaction';
  headline: string;
  transaction: TransactionSummary;
  invoice?: undefined;
}

export type ExplainResult = InvoiceResult | TransactionResult;

export function isIntegerString(value: unknown): value is string {
  return isString(value) && /^-?(?:0|[1-9]\d*)$/.test(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return isSafeInteger(value) && value >= 0;
}

function isNonEmptyString(value: unknown): value is string {
  return isString(value) && value.trim() !== '';
}

function isHexOf(length?: number): Guard<string> {
  return (value: unknown): value is string =>
    isString(value) &&
    /^(?:[0-9a-f]{2})*$/.test(value) &&
    (length === undefined || value.length === length);
}

function isTimestamp(value: unknown): value is string {
  return isString(value) && /^\d{4}-\d{2}-\d{2}T/.test(value) && !Number.isNaN(Date.parse(value));
}

const HASH_HEX_LENGTH = 64;
const PUBKEY_HEX_LENGTH = 66;

export const featureShape: Shape<InvoiceFeature> = {
  bit: isNonNegativeInteger,
  name: isString,
  required: isBoolean,
};

export const invoiceShape: Shape<InvoiceSummary> = {
  network: isString,
  amount_msat: isOptional(isIntegerString),
  description: isOptional(isString),
  description_hash: isOptional(isHexOf(HASH_HEX_LENGTH)),
  payment_hash: isHexOf(HASH_HEX_LENGTH),
  payee: isHexOf(PUBKEY_HEX_LENGTH),
  created_at: isTimestamp,
  expiry_seconds: isNonNegativeInteger,
  expires_at: isTimestamp,
  expired: isBoolean,
  min_final_cltv_delta: isNonNegativeInteger,
  fallback_address: isOptional(isString),
  route_hints: isNonNegativeInteger,
  blinded_paths: isNonNegativeInteger,
  features: isArrayOf(isShape(featureShape)),
};

export const inputShape: Shape<TransactionInput> = {
  outpoint: isString,
  sequence: isNonNegativeInteger,
  signals_rbf: isBoolean,
  relative_lock: isOptional(isString),
  witness_items: isNonNegativeInteger,
  coinbase: isBoolean,
};

export const outputShape: Shape<TransactionOutput> = {
  value_sats: isIntegerString,
  script_hex: isHexOf(),
  script_type: isString,
  address: isOptional(isString),
};

export const transactionShape: Shape<TransactionSummary> = {
  network: isString,
  txid: isHexOf(HASH_HEX_LENGTH),
  wtxid: isHexOf(HASH_HEX_LENGTH),
  version: isSafeInteger,
  locktime: isNonNegativeInteger,
  locktime_meaning: isNonEmptyString,
  locktime_status: isLockStatus,
  coinbase: isBoolean,
  segwit: isBoolean,
  size_bytes: isNonNegativeInteger,
  stripped_bytes: isNonNegativeInteger,
  weight: isNonNegativeInteger,
  vsize: isNonNegativeInteger,
  signals_rbf: isBoolean,
  inputs: isArrayOf(isShape(inputShape)),
  outputs: isArrayOf(isShape(outputShape)),
  total_out_sats: isIntegerString,
};

export const resultFields = ['kind', 'headline', 'invoice', 'transaction'] as const;

function hasOneDescription(value: InvoiceSummary): boolean {
  return (value.description === undefined) !== (value.description_hash === undefined);
}

const isInvoiceShape = isShape(invoiceShape);

export function isInvoiceSummary(value: unknown): value is InvoiceSummary {
  return isInvoiceShape(value) && hasOneDescription(value);
}

export const isTransactionSummary: Guard<TransactionSummary> = isShape(transactionShape);

export function isExplainResult(value: unknown): value is ExplainResult {
  if (!isRecord(value) || !isNonEmptyString(value.headline)) return false;
  if (value.kind === 'invoice') {
    return isInvoiceSummary(value.invoice) && value.transaction === undefined;
  }
  if (value.kind === 'transaction') {
    return isTransactionSummary(value.transaction) && value.invoice === undefined;
  }
  return false;
}
