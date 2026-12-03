import type { PaymentRecord } from './index.js';

export const ATTRIBUTION_LIMIT = 2_000_000;

export interface PaymentAttribution {
  version: 1;
  network: 'regtest';
  eventId: string;
  paymentHash: string;
  agentId: string;
  model: string;
  runId: string;
  requestId: string;
  recordedAt: string;
}

function isIdentifier(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_./:@-]{0,127}$/.test(value);
}
function isUuid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
  );
}

export function parsePaymentAttributions(input: string): PaymentAttribution[] {
  if (input.length > ATTRIBUTION_LIMIT) throw new Error('Attribution log is too large.');
  const lines = input.split(String.fromCharCode(10)).filter(line => line.trim().length > 0);
  if (lines.length > 10_000) throw new Error('Too many attribution records.');
  return lines.map(line => {
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      throw new Error('Invalid attribution record.');
    }
    const keys = [
      'version',
      'network',
      'eventId',
      'paymentHash',
      'agentId',
      'model',
      'runId',
      'requestId',
      'recordedAt',
    ];
    if (
      typeof value !== 'object' ||
      value === null ||
      Array.isArray(value) ||
      Object.keys(value).some(key => !keys.includes(key)) ||
      !('version' in value) ||
      value.version !== 1 ||
      !('network' in value) ||
      value.network !== 'regtest' ||
      !('eventId' in value) ||
      typeof value.eventId !== 'string' ||
      !/^[1-9][0-9]{0,18}$/.test(value.eventId) ||
      !('paymentHash' in value) ||
      typeof value.paymentHash !== 'string' ||
      !/^[0-9a-f]{64}$/.test(value.paymentHash) ||
      !('agentId' in value) ||
      !isIdentifier(value.agentId) ||
      !('model' in value) ||
      !isIdentifier(value.model) ||
      !('runId' in value) ||
      !isUuid(value.runId) ||
      !('requestId' in value) ||
      !isUuid(value.requestId) ||
      !('recordedAt' in value) ||
      typeof value.recordedAt !== 'string' ||
      !Number.isFinite(Date.parse(value.recordedAt)) ||
      new Date(value.recordedAt).toISOString() !== value.recordedAt
    )
      throw new Error('Invalid attribution record.');
    return {
      version: 1,
      network: 'regtest',
      eventId: value.eventId,
      paymentHash: value.paymentHash,
      agentId: value.agentId,
      model: value.model,
      runId: value.runId,
      requestId: value.requestId,
      recordedAt: value.recordedAt,
    };
  });
}

export function attributePayment(
  record: PaymentRecord,
  claims: readonly PaymentAttribution[],
): PaymentRecord {
  if (record.paymentStatus !== 'settled') return record;
  const matches = claims.filter(
    claim =>
      record.network === claim.network &&
      record.id === 'lnget:' + claim.eventId &&
      record.paymentHash === claim.paymentHash,
  );
  const first = matches[0];
  if (!first) return record;
  if (matches.some(claim => claim.agentId !== first.agentId || claim.model !== first.model))
    return { ...record, agentId: null, model: null };
  return { ...record, agentId: first.agentId, model: first.model };
}
