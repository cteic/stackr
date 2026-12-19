import { describe, expect, it } from 'vitest';

import type { SecureStorage } from './contracts/signer';
import { paymentKey } from './send-flow';
import {
  createUncertainPaymentStore,
  UNCERTAIN_PAYMENT_TTL_MS,
  UNCERTAIN_PAYMENTS_KEY,
  type UncertainPayment,
} from './uncertain-payments';

function createMemorySecureStorage(): SecureStorage {
  const map = new Map<string, string>();
  return {
    get: async (key) => map.get(key) ?? null,
    set: async (key, value) => {
      map.set(key, value);
    },
    delete: async (key) => {
      map.delete(key);
    },
  };
}

const RECIPIENT = '0xabCDeF0123456789AbcdEf0123456789aBCDEF01';

function payment(key: string): Omit<UncertainPayment, 'recordedAt'> {
  return {
    key,
    pending: { chain: 'eth', signed: '0x02f8' },
    feeDisplay: '0.0001 ETH',
    reason: 'no reply within 30s',
  };
}

describe('createUncertainPaymentStore', () => {
  it('blocks the same payment, in any address case, until it is forgotten', async () => {
    const store = createUncertainPaymentStore();
    const key = paymentKey('eth', RECIPIENT, 10n);
    await store.record(payment(key));

    expect(store.find(paymentKey('eth', RECIPIENT.toLowerCase(), 10n))?.pending).toEqual({
      chain: 'eth',
      signed: '0x02f8',
    });
    expect(store.find(paymentKey('eth', RECIPIENT, 11n))).toBeUndefined();

    await store.forget(key);
    expect(store.find(key)).toBeUndefined();
  });

  it('keeps the block after an app restart', async () => {
    const storage = createMemorySecureStorage();
    const key = paymentKey('eth', RECIPIENT, 10n);
    await createUncertainPaymentStore({ storage, now: () => 1_000 }).record(payment(key));

    const restarted = createUncertainPaymentStore({ storage, now: () => 2_000 });
    await restarted.load();
    expect(restarted.find(key)?.pending).toEqual({ chain: 'eth', signed: '0x02f8' });
    expect(restarted.find(key)?.recordedAt).toBe(1_000);
  });

  it('lets the block lapse after the time limit', async () => {
    const storage = createMemorySecureStorage();
    const key = paymentKey('eth', RECIPIENT, 10n);
    await createUncertainPaymentStore({ storage, now: () => 0 }).record(payment(key));

    const later = createUncertainPaymentStore({ storage, now: () => UNCERTAIN_PAYMENT_TTL_MS + 1 });
    await later.load();
    expect(later.find(key)).toBeUndefined();
  });

  it('removes the saved blocks on clear', async () => {
    const storage = createMemorySecureStorage();
    const store = createUncertainPaymentStore({ storage });
    await store.record(payment(paymentKey('eth', RECIPIENT, 10n)));
    await store.clear();
    expect(store.getState()).toEqual([]);
    expect(await storage.get(UNCERTAIN_PAYMENTS_KEY)).toBeNull();
  });
});
