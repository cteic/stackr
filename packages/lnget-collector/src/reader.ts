import { DatabaseSync } from 'node:sqlite';
import { attributePayment } from '@stackr/payment-activity/attribution';
import { readAttributions } from './attribution.js';
import {
  parsePaymentRecords,
  type PaymentRecord,
  type RequestStatus,
} from '@stackr/payment-activity';
import {
  LNGET_RECORD_LIMIT,
  type LngetSnapshot,
  type TestPaymentNetwork,
} from '@stackr/payment-activity/live';

export interface LngetReader {
  snapshot(): LngetSnapshot;
  close(): void;
}

function utcTimestamp(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Invalid event timestamp.');
  const match =
    /^([0-9]{4}-[0-9]{2}-[0-9]{2}) ([0-9]{2}:[0-9]{2}:[0-9]{2})(?:[.]([0-9]{1,9}))?(?: [+]0000 UTC)?$/.exec(
      value,
    );
  if (!match) throw new Error('Invalid event timestamp.');
  return match[1] + 'T' + match[2] + '.' + (match[3] ?? '').padEnd(3, '0').slice(0, 3) + 'Z';
}

function deliveryStatus(value: unknown): RequestStatus {
  if (typeof value !== 'string' || !/^(0|[1-5][0-9]{2})$/.test(value))
    throw new Error('Invalid response status.');
  const code = Number(value);
  if (code >= 200 && code < 300) return 'succeeded';
  if (code >= 400) return 'failed';
  return 'pending';
}

function millisats(value: unknown): string {
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]{0,18})$/.test(value))
    throw new Error('Invalid event amount.');
  return (BigInt(value) * 1000n).toString();
}

function normalizeEvent(value: unknown, network: TestPaymentNetwork): PaymentRecord {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('id' in value) ||
    typeof value.id !== 'string' ||
    !/^[1-9][0-9]{0,18}$/.test(value.id) ||
    !('url' in value) ||
    typeof value.url !== 'string' ||
    value.url.length > 16384 ||
    !('scheme' in value) ||
    value.scheme !== 'l402' ||
    !('status' in value) ||
    !['success', 'failed', 'pending'].includes(String(value.status)) ||
    !('created_at' in value) ||
    !('amount_sat' in value) ||
    !('fee_sat' in value) ||
    !('payment_hash' in value) ||
    !('status_code' in value)
  )
    throw new Error('Unsupported event.');
  const url = new URL(value.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    throw new Error('Unsupported service.');
  const hash =
    typeof value.payment_hash === 'string' && /^[0-9a-f]{64}$/.test(value.payment_hash)
      ? value.payment_hash
      : null;
  const record: PaymentRecord = {
    id: 'lnget:' + value.id,
    occurredAt: utcTimestamp(value.created_at),
    network,
    serviceOrigin: url.origin,
    agentId: null,
    model: null,
    paymentHash: hash,
    amountMsat: millisats(value.amount_sat),
    feeMsat: millisats(value.fee_sat),
    paymentStatus: value.status === 'success' ? 'settled' : 'unknown',
    requestStatus: deliveryStatus(value.status_code),
    cacheHit: false,
  };
  const [validated] = parsePaymentRecords(JSON.stringify([record]));
  if (!validated) throw new Error('Invalid event.');
  return validated;
}

export function openLngetReader(path: string, network: TestPaymentNetwork): LngetReader {
  if (network !== 'regtest' && network !== 'signet')
    throw new Error('Only test networks are supported.');
  const db = new DatabaseSync(path, { readOnly: true, allowExtension: false });
  try {
    db.exec('PRAGMA busy_timeout=1000');
    const statement = db.prepare(
      'SELECT CAST(id AS TEXT) AS id, url, payment_hash, ' +
        'CAST(amount_sat AS TEXT) AS amount_sat, CAST(fee_sat AS TEXT) AS fee_sat, ' +
        'status, CAST(status_code AS TEXT) AS status_code, CAST(created_at AS TEXT) AS created_at, scheme ' +
        'FROM events ORDER BY id DESC LIMIT ' +
        (LNGET_RECORD_LIMIT + 1),
    );
    return {
      snapshot() {
        const rows = statement.all();
        const records: PaymentRecord[] = [];
        const attributions = readAttributions(path);
        let omitted = 0;
        for (const row of rows.slice(0, LNGET_RECORD_LIMIT)) {
          try {
            records.push(attributePayment(normalizeEvent(row, network), attributions));
          } catch {
            omitted += 1;
          }
        }
        return {
          version: 1,
          network,
          observedAt: new Date().toISOString(),
          omitted,
          truncated: rows.length > LNGET_RECORD_LIMIT,
          records,
        };
      },
      close() {
        db.close();
      },
    };
  } catch (reason) {
    db.close();
    throw reason;
  }
}
