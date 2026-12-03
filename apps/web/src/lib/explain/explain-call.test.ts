import { describe, expect, it } from 'vitest';
import { GoCallError, type Guard } from '@/lib/go-wasm';
import {
  isNetwork,
  runExplain,
  unixSeconds,
  type ExplainModule,
  type ExplainRequest,
} from './explain-call';

const INVOICE = {
  kind: 'invoice',
  headline: 'Pay 250,000 sats to 03e715...d9ad for "1 cup coffee". Expired 1 Jun 2017.',
  invoice: {
    network: 'mainnet',
    amount_msat: '250000000',
    description: '1 cup coffee',
    payment_hash: '0001020304050607080900010203040506070809000102030405060708090102',
    payee: '03e7156ae33b0a208d0744199163177e909e80176e55d97a2f221ede0f934dd9ad',
    created_at: '2017-06-01T10:57:38Z',
    expiry_seconds: 60,
    expires_at: '2017-06-01T10:58:38Z',
    expired: true,
    min_final_cltv_delta: 24,
    route_hints: 0,
    blinded_paths: 0,
    features: [],
  },
};

/** A fake module that answers explain with `value`, through the caller's guard. */
function answering(value: unknown, calls: unknown[][] = []): ExplainModule {
  return {
    call<T>(_name: string, args: readonly unknown[], guard: Guard<T>): T {
      calls.push([...args]);
      if (!guard(value)) throw new GoCallError('bad_result', 'explain returned a rejected value.');
      return value;
    },
  };
}

function throwing(error: unknown): ExplainModule {
  return {
    call() {
      throw error;
    },
  };
}

const REQUEST: ExplainRequest = { input: 'lnbc...', network: 'mainnet', nowUnix: 1_796_256_000 };

describe('runExplain', () => {
  it('passes the input, network and caller clock, and returns the view', () => {
    const calls: unknown[][] = [];
    const outcome = runExplain(answering(INVOICE, calls), REQUEST);

    expect(calls).toEqual([['lnbc...', { network: 'mainnet', nowUnix: 1_796_256_000 }]]);
    expect(outcome.status).toBe('ok');
    if (outcome.status !== 'ok') return;
    expect(outcome.view.headline).toBe(INVOICE.headline);
    expect(outcome.view.kind).toBe('invoice');
  });

  it('maps a decoder error code to its message and keeps the decoder detail', () => {
    const outcome = runExplain(
      throwing(new GoCallError('invalid_invoice', 'unknown multiplier x')),
      REQUEST,
    );
    expect(outcome).toMatchObject({
      status: 'error',
      code: 'invalid_invoice',
      title: 'Invalid Lightning invoice',
      detail: 'unknown multiplier x',
    });
  });

  it('reports a result that fails the guard as bad_result', () => {
    const outcome = runExplain(answering({ kind: 'invoice', headline: 'x' }), REQUEST);
    expect(outcome).toMatchObject({ status: 'error', code: 'bad_result' });
  });

  it('turns any other throw into an internal error', () => {
    expect(runExplain(throwing(new Error('boom')), REQUEST)).toMatchObject({
      status: 'error',
      code: 'internal',
      detail: 'boom',
    });
    expect(runExplain(throwing('text'), REQUEST)).toMatchObject({ detail: 'text' });
  });
});

describe('helpers', () => {
  it('accepts only the four networks', () => {
    expect(['mainnet', 'testnet', 'signet', 'regtest'].every(isNetwork)).toBe(true);
    expect(isNetwork('testnet4')).toBe(false);
  });

  it('floors milliseconds to whole Unix seconds', () => {
    expect(unixSeconds(1_796_256_000_999)).toBe(1_796_256_000);
  });
});
