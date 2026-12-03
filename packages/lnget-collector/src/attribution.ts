import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import {
  ATTRIBUTION_LIMIT,
  parsePaymentAttributions,
  type PaymentAttribution,
} from '@stackr/payment-activity/attribution';

export function readAttributions(databasePath: string): PaymentAttribution[] {
  let descriptor: number | undefined;
  try {
    descriptor = openSync(
      databasePath + '.stackr-attribution.jsonl',
      constants.O_RDONLY | constants.O_NOFOLLOW,
    );
    const info = fstatSync(descriptor);
    if (!info.isFile() || (info.mode & 0o077) !== 0 || info.size > ATTRIBUTION_LIMIT) return [];
    const bytes = Buffer.alloc(ATTRIBUTION_LIMIT + 1);
    const length = readSync(descriptor, bytes, 0, bytes.length, 0);
    if (length > ATTRIBUTION_LIMIT) return [];
    return parsePaymentAttributions(bytes.subarray(0, length).toString('utf8'));
  } catch {
    return [];
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
}
