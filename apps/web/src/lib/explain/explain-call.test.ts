import { describe, expect, it } from 'vitest';
import { BtcHrtError, type ExplainResult, type LoadedDecoder } from '@cteic/btc-hrt';
import { announceOutcome, runExplain, type ExplainRequest } from './explain-call';

const REQUEST: ExplainRequest = {
  input: 'lnbc1...',
  network: 'mainnet',
  nowMs: 1_765_000_000_500,
  owned: [],
};

const RESULT: ExplainResult = {
  kind: 'transaction',
  headline: 'Moves 1 BTC from 1 input to 1 output.',
  transaction: {
    network: 'mainnet',
    txid: 'a'.repeat(64),
    wtxid: 'b'.repeat(64),
    version: 2,
    locktime: 0,
    locktime_meaning: 'no locktime',
    locktime_status: 'none',
    coinbase: false,
    segwit: true,
    size_bytes: 200,
    stripped_bytes: 100,
    weight: 500,
    vsize: 125,
    signals_rbf: false,
    inputs: [],
    outputs: [],
    total_out_sats: '100000000',
  },
};

function decoder(explain: LoadedDecoder['explain']): Pick<LoadedDecoder, 'explain'> {
  return { explain };
}

describe('runExplain', () => {
  it('passes whole seconds and the network, and returns the view', () => {
    const calls: unknown[] = [];
    const outcome = runExplain(
      decoder((input, options) => {
        calls.push([input, options]);
        return RESULT;
      }),
      REQUEST,
    );

    expect(calls).toEqual([['lnbc1...', { nowUnix: 1_765_000_000, network: 'mainnet' }]]);
    expect(outcome.status).toBe('ok');
    expect(announceOutcome(outcome)).toBe('Moves 1 BTC from 1 input to 1 output.');
  });

  it('maps a decoder error to its code, words and the decoder’s detail', () => {
    const outcome = runExplain(
      decoder(() => {
        throw new BtcHrtError('invalid_invoice', 'unknown multiplier x');
      }),
      REQUEST,
    );

    expect(outcome).toEqual({
      status: 'error',
      code: 'invalid_invoice',
      title: 'Invalid Lightning invoice',
      help: expect.stringContaining('BOLT 11'),
      detail: 'unknown multiplier x',
    });
    expect(announceOutcome(outcome)).toMatch(/^Invalid Lightning invoice\. /);
  });

  it('maps anything else to internal', () => {
    const outcome = runExplain(
      decoder(() => {
        throw new TypeError('boom');
      }),
      REQUEST,
    );

    expect(outcome).toMatchObject({ status: 'error', code: 'internal', detail: 'boom' });
  });
});
