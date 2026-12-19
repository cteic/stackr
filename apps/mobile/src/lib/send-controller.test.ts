import { describe, expect, it, vi } from 'vitest';

import {
  createQuoteSequencer,
  runMove,
  runMoveQuote,
  runQuote,
  runRebroadcast,
  runSend,
} from './send-controller';
import {
  moveKey,
  paymentKey,
  REBROADCAST_REFUSED_MESSAGE,
  type ProtectedCoinMoveQuote,
  type SendQuote,
  type SendResult,
} from './send-flow';
import { createUncertainPaymentStore } from './uncertain-payments';

const SOL_A = '7Np41oeYqPefeNQEHSv1UDhYrehxin3NStELsSKCT4K2';
const SOL_B = 'GsbwXfJraMomNxBcjYLcG3mxkBUiyWXAB32fGbSMQRdW';

function solQuote(recipient: string, amountLamports: bigint): SendQuote {
  return {
    chain: 'sol',
    recipient,
    amountLamports,
    feeLamports: 5_000n,
    totalDebitLamports: amountLamports + 5_000n,
  };
}

const MOVE: ProtectedCoinMoveQuote = {
  outpoint: `${'a'.repeat(64)}:0`,
  coinValueSats: 546n,
  recipient: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
  feeRateSatPerVbyte: 5,
  inputs: [],
  feeSats: 1_000n,
  changeSats: 9_000n,
};

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function uncertainResult(): SendResult {
  return {
    status: 'uncertain',
    chain: 'sol',
    reason: 'no reply within 30s',
    pending: { chain: 'sol', signed: 'c2lnbmVk' },
    feeDisplay: '0.000005 SOL',
  };
}

describe('review send (stale quote guard)', () => {
  it('drops a quote that arrives after a newer request', async () => {
    const sequencer = createQuoteSequencer();
    const slow = deferred<SendQuote>();
    const first = runQuote(sequencer, () => slow.promise);
    const second = runQuote(sequencer, () => Promise.resolve(solQuote(SOL_B, 2n)));
    slow.resolve(solQuote(SOL_A, 1n));

    await expect(first).resolves.toEqual({ status: 'stale' });
    await expect(second).resolves.toEqual({ status: 'ready', quote: solQuote(SOL_B, 2n) });
  });

  it('drops a quote that arrives after Edit', async () => {
    const sequencer = createQuoteSequencer();
    const slow = deferred<SendQuote>();
    const run = runQuote(sequencer, () => slow.promise);
    sequencer.cancel();
    slow.resolve(solQuote(SOL_A, 1n));
    await expect(run).resolves.toEqual({ status: 'stale' });
  });

  it('signs the quote, and blocks by the quote, not by the form', async () => {
    const blocks = createUncertainPaymentStore();
    const execute = vi.fn(() => Promise.resolve(uncertainResult()));
    const run = await runSend({
      quote: solQuote(SOL_A, 1_000n),
      blocks,
      authenticate: () => Promise.resolve('passed'),
      execute,
    });
    expect(execute).toHaveBeenCalledWith(solQuote(SOL_A, 1_000n));
    expect(run).toMatchObject({ status: 'done', key: paymentKey('sol', SOL_A, 1_000n) });
    expect(blocks.find(paymentKey('sol', SOL_A, 1_000n))).toBeDefined();

    const again = await runSend({
      quote: solQuote(SOL_A, 1_000n),
      blocks,
      authenticate: () => Promise.resolve('passed'),
      execute,
    });
    expect(again.status).toBe('blocked');
    expect(execute).toHaveBeenCalledTimes(1);
  });
});

describe('send same transaction again', () => {
  async function blocked() {
    const blocks = createUncertainPaymentStore();
    const key = paymentKey('sol', SOL_A, 1_000n);
    await blocks.record({
      key,
      pending: { chain: 'sol', signed: 'c2lnbmVk' },
      feeDisplay: '0.000005 SOL',
      reason: 'no reply within 30s',
    });
    return { blocks, key };
  }

  it('keeps the block and says it may be sent when the node refuses the repeat', async () => {
    const { blocks, key } = await blocked();
    const result = await runRebroadcast({
      key,
      blocks,
      rebroadcast: () =>
        Promise.resolve({ status: 'rejected', chain: 'sol', reason: 'Blockhash not found' }),
    });
    expect(result?.status).toBe('uncertain');
    if (result?.status !== 'uncertain') return;
    expect(result.reason).toContain(REBROADCAST_REFUSED_MESSAGE);
    expect(blocks.find(key)).toBeDefined();
  });

  it('keeps the block when the repeat is uncertain again', async () => {
    const { blocks, key } = await blocked();
    await runRebroadcast({ key, blocks, rebroadcast: () => Promise.resolve(uncertainResult()) });
    expect(blocks.find(key)).toBeDefined();
  });

  it('lifts the block only when the network accepts', async () => {
    const { blocks, key } = await blocked();
    await runRebroadcast({
      key,
      blocks,
      rebroadcast: () =>
        Promise.resolve({ status: 'accepted', chain: 'sol', txid: 'sig', feeDisplay: '' }),
    });
    expect(blocks.find(key)).toBeUndefined();
  });
});

describe('move coin safely', () => {
  it('shows a review before anything is signed', async () => {
    const blocks = createUncertainPaymentStore();
    const fetchQuote = vi.fn(() => Promise.resolve(MOVE));
    const authenticate = vi.fn(() => Promise.resolve<'passed'>('passed'));
    const execute = vi.fn(() => Promise.resolve(uncertainResult()));

    const quoted = await runMoveQuote({
      outpoint: MOVE.outpoint,
      blocks,
      sequencer: createQuoteSequencer(),
      fetchQuote,
    });
    expect(quoted).toEqual({ status: 'ready', quote: MOVE });
    expect(authenticate).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();

    const run = await runMove({ quote: MOVE, blocks, authenticate, execute });
    expect(execute).toHaveBeenCalledWith(MOVE);
    expect(run).toMatchObject({ status: 'done', key: moveKey(MOVE.outpoint) });
  });

  it('refuses a second move of a coin whose first move got no clear answer', async () => {
    const blocks = createUncertainPaymentStore();
    await blocks.record({
      key: moveKey(MOVE.outpoint),
      pending: { chain: 'btc', signed: '0200' },
      feeDisplay: '0.00001 BTC',
      reason: 'no reply',
    });
    const fetchQuote = vi.fn(() => Promise.resolve(MOVE));
    const execute = vi.fn(() => Promise.resolve(uncertainResult()));

    await expect(
      runMoveQuote({
        outpoint: MOVE.outpoint,
        blocks,
        sequencer: createQuoteSequencer(),
        fetchQuote,
      })
    ).resolves.toEqual({ status: 'blocked', key: moveKey(MOVE.outpoint) });
    await expect(
      runMove({ quote: MOVE, blocks, authenticate: () => Promise.resolve('passed'), execute })
    ).resolves.toEqual({ status: 'blocked', key: moveKey(MOVE.outpoint) });
    expect(fetchQuote).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });
});
