import { parsePaymentRecords, type PaymentRecord } from './index.js';

export type TestPaymentNetwork = 'regtest' | 'signet';
export const LNGET_RECORD_LIMIT = 1000;

export interface LngetSnapshot {
  version: 1;
  network: TestPaymentNetwork;
  observedAt: string;
  omitted: number;
  truncated: boolean;
  records: PaymentRecord[];
}

export function parseLngetSnapshot(input: string): LngetSnapshot {
  if (input.length > 2_000_000) throw new Error('Local payment response is too large.');
  let value: unknown;
  try {
    value = JSON.parse(input);
  } catch {
    throw new Error('Invalid local payment response.');
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error('Invalid local payment response.');
  const keys = ['version', 'network', 'observedAt', 'omitted', 'truncated', 'records'];
  if (Object.keys(value).some(key => !keys.includes(key)))
    throw new Error('Invalid local payment response.');
  if (
    !('version' in value) ||
    value.version !== 1 ||
    !('network' in value) ||
    (value.network !== 'regtest' && value.network !== 'signet') ||
    !('observedAt' in value) ||
    typeof value.observedAt !== 'string' ||
    !Number.isFinite(Date.parse(value.observedAt)) ||
    new Date(value.observedAt).toISOString() !== value.observedAt ||
    !('omitted' in value) ||
    typeof value.omitted !== 'number' ||
    !Number.isSafeInteger(value.omitted) ||
    value.omitted < 0 ||
    value.omitted > LNGET_RECORD_LIMIT ||
    !('truncated' in value) ||
    typeof value.truncated !== 'boolean' ||
    !('records' in value) ||
    !Array.isArray(value.records) ||
    value.records.length > LNGET_RECORD_LIMIT
  )
    throw new Error('Invalid local payment response.');
  const records = parsePaymentRecords(JSON.stringify(value.records));
  if (records.some(record => record.network !== value.network))
    throw new Error('Local payment network mismatch.');
  return {
    version: 1,
    network: value.network,
    observedAt: value.observedAt,
    omitted: value.omitted,
    truncated: value.truncated,
    records,
  };
}
