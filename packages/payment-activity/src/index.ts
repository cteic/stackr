export type PaymentStatus = 'settled' | 'not-paid' | 'unknown';
export type RequestStatus = 'succeeded' | 'failed' | 'refused' | 'pending';
export type PaymentNetwork = 'mainnet' | 'signet' | 'regtest';

export interface PaymentRecord {
  id: string;
  occurredAt: string;
  network: PaymentNetwork;
  serviceOrigin: string;
  agentId: string | null;
  model: string | null;
  paymentHash: string | null;
  amountMsat: string;
  feeMsat: string;
  paymentStatus: PaymentStatus;
  requestStatus: RequestStatus;
  cacheHit: boolean;
}

export interface PaymentActivitySummary {
  network: PaymentNetwork | null;
  requests: number;
  payments: number;
  spentMsat: string;
  feesMsat: string;
  paidButFailed: number;
  refused: number;
  cached: number;
  unknownPayments: number;
  byModel: ModelSpend[];
  byAgent: AgentSpend[];
}

export interface ModelSpend {
  model: string | null;
  payments: number;
  spentMsat: string;
}

export interface AgentSpend {
  agentId: string | null;
  payments: number;
  spentMsat: string;
}

const recordKeys = [
  'id',
  'occurredAt',
  'network',
  'serviceOrigin',
  'agentId',
  'model',
  'paymentHash',
  'amountMsat',
  'feeMsat',
  'paymentStatus',
  'requestStatus',
  'cacheHit',
];

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isLabel(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= 128 &&
    !Array.from(value).some(
      character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    )
  );
}

function isAmount(value: unknown): value is string {
  return typeof value === 'string' && /^(0|[1-9][0-9]{0,29})$/.test(value);
}

function isOrigin(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 256) return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && value === url.origin;
  } catch {
    return false;
  }
}

function parseRecord(value: unknown): PaymentRecord {
  if (!isObject(value) || Object.keys(value).some(key => !recordKeys.includes(key))) {
    throw new Error('Each record must contain only the documented payment fields.');
  }
  const {
    id,
    occurredAt,
    network,
    serviceOrigin,
    agentId,
    model,
    paymentHash,
    amountMsat,
    feeMsat,
    paymentStatus,
    requestStatus,
    cacheHit,
  } = value;
  if (
    !isLabel(id) ||
    typeof occurredAt !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(occurredAt) ||
    !Number.isFinite(Date.parse(occurredAt)) ||
    new Date(occurredAt).toISOString() !==
      occurredAt.replace(/Z$/, occurredAt.includes('.') ? 'Z' : '.000Z')
  )
    throw new Error('Invalid record ID or UTC timestamp.');
  if (network !== 'mainnet' && network !== 'signet' && network !== 'regtest')
    throw new Error('Invalid payment network.');
  if (!isOrigin(serviceOrigin))
    throw new Error('Service must be an HTTP origin without credentials, paths or query strings.');
  if ((agentId !== null && !isLabel(agentId)) || (model !== null && !isLabel(model)))
    throw new Error('Agent and model must be labels or null.');
  if (
    paymentHash !== null &&
    (typeof paymentHash !== 'string' || !/^[0-9a-f]{64}$/.test(paymentHash))
  )
    throw new Error('Invalid payment hash.');
  if (!isAmount(amountMsat) || !isAmount(feeMsat))
    throw new Error('Amounts must be non-negative integer millisatoshi strings.');
  if (paymentStatus !== 'settled' && paymentStatus !== 'not-paid' && paymentStatus !== 'unknown')
    throw new Error('Invalid payment status.');
  if (
    requestStatus !== 'succeeded' &&
    requestStatus !== 'failed' &&
    requestStatus !== 'refused' &&
    requestStatus !== 'pending'
  )
    throw new Error('Invalid request status.');
  if (typeof cacheHit !== 'boolean') throw new Error('Invalid cache flag.');
  if (paymentStatus === 'settled' && paymentHash === null)
    throw new Error('Settled payments require a payment hash.');
  if (paymentStatus === 'not-paid' && (amountMsat !== '0' || feeMsat !== '0'))
    throw new Error('Unpaid requests cannot report spend.');
  if (cacheHit && paymentStatus !== 'not-paid')
    throw new Error('Cached access cannot claim a new payment.');
  if (requestStatus === 'refused' && paymentStatus !== 'not-paid')
    throw new Error('A refused request cannot claim a payment.');
  return {
    id,
    occurredAt,
    network,
    serviceOrigin,
    agentId,
    model,
    paymentHash,
    amountMsat,
    feeMsat,
    paymentStatus,
    requestStatus,
    cacheHit,
  };
}

export function parsePaymentRecords(input: string): PaymentRecord[] {
  if (input.length > 2_000_000) throw new Error('Payment export exceeds the import limit.');
  let value: unknown;
  try {
    value = JSON.parse(input);
  } catch {
    throw new Error('Invalid JSON. Import a JSON array of payment records.');
  }
  if (!Array.isArray(value) || value.length > 10_000)
    throw new Error('Expected at most 10,000 payment records.');
  const records = value.map(parseRecord);
  summarizePaymentRecords(records);
  return records;
}

export function summarizePaymentRecords(input: readonly PaymentRecord[]): PaymentActivitySummary {
  const records = input.map(parseRecord);
  const network = records[0]?.network ?? null;
  if (records.some(record => record.network !== network))
    throw new Error('Summarize each payment network separately.');
  const attempts = new Map<string, PaymentRecord>();
  const payments = new Map<string, PaymentRecord>();
  for (const record of records) {
    const previousAttempt = attempts.get(record.id);
    if (previousAttempt && JSON.stringify(previousAttempt) !== JSON.stringify(record))
      throw new Error('Conflicting records share a request ID.');
    attempts.set(record.id, record);
    if (record.paymentStatus !== 'settled') continue;
    const key = `${record.network}:${record.paymentHash}`;
    const previous = payments.get(key);
    if (
      previous &&
      (previous.amountMsat !== record.amountMsat ||
        previous.feeMsat !== record.feeMsat ||
        previous.serviceOrigin !== record.serviceOrigin)
    )
      throw new Error('Conflicting records share a payment hash.');
    const model = previous && previous.model !== record.model ? null : record.model;
    const agentId = previous && previous.agentId !== record.agentId ? null : record.agentId;
    payments.set(key, { ...record, model, agentId });
  }
  let spent = 0n;
  let fees = 0n;
  const models = new Map<string | null, { payments: number; spent: bigint }>();
  const agents = new Map<string | null, { payments: number; spent: bigint }>();
  for (const payment of payments.values()) {
    const total = BigInt(payment.amountMsat) + BigInt(payment.feeMsat);
    spent += total;
    fees += BigInt(payment.feeMsat);
    const group = models.get(payment.model) ?? { payments: 0, spent: 0n };
    models.set(payment.model, { payments: group.payments + 1, spent: group.spent + total });
    const agent = agents.get(payment.agentId) ?? { payments: 0, spent: 0n };
    agents.set(payment.agentId, { payments: agent.payments + 1, spent: agent.spent + total });
  }
  const requests = [...attempts.values()];
  return {
    network,
    requests: requests.length,
    payments: payments.size,
    spentMsat: spent.toString(),
    feesMsat: fees.toString(),
    paidButFailed: requests.filter(
      record => record.paymentStatus === 'settled' && record.requestStatus === 'failed',
    ).length,
    refused: requests.filter(record => record.requestStatus === 'refused').length,
    cached: requests.filter(record => record.cacheHit).length,
    unknownPayments: requests.filter(record => record.paymentStatus === 'unknown').length,
    byAgent: [...agents].map(([agentId, group]) => ({
      agentId,
      payments: group.payments,
      spentMsat: group.spent.toString(),
    })),
    byModel: [...models].map(([model, group]) => ({
      model,
      payments: group.payments,
      spentMsat: group.spent.toString(),
    })),
  };
}
