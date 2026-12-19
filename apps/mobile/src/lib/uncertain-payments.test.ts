import { describe, expect, it } from 'vitest';

import { paymentKey } from './send-flow';
import { createUncertainPaymentStore } from './uncertain-payments';

const RECIPIENT = '0xabCDeF0123456789AbcdEf0123456789aBCDEF01';

describe('createUncertainPaymentStore', () => {
  it('blocks the same payment, in any address case, until it is forgotten', () => {
    const store = createUncertainPaymentStore();
    const key = paymentKey('eth', RECIPIENT, 10n);
    store.record({
      key,
      pending: { chain: 'eth', signed: '0x02f8' },
      feeDisplay: '0.0001 ETH',
      reason: 'no reply within 30s',
    });

    expect(store.find(paymentKey('eth', RECIPIENT.toLowerCase(), 10n))?.pending).toEqual({
      chain: 'eth',
      signed: '0x02f8',
    });
    expect(store.find(paymentKey('eth', RECIPIENT, 11n))).toBeUndefined();

    store.forget(key);
    expect(store.find(key)).toBeUndefined();
  });
});
