import {
  moveKey,
  quotePaymentKey,
  REBROADCAST_REFUSED_MESSAGE,
  type PendingBroadcast,
  type ProtectedCoinMoveQuote,
  type SendQuote,
  type SendResult,
} from './send-flow';
import type { UncertainPayment } from './uncertain-payments';

/**
 * The send screen's handlers, without React or native modules, so tests can
 * drive them. The screen passes in its stores and the network calls.
 */

export type AuthOutcome = 'passed' | 'failed' | 'unavailable';

/** The parts of the uncertain payment store the handlers use. */
export interface UncertainBlocks {
  record(payment: Omit<UncertainPayment, 'recordedAt'>): Promise<void>;
  forget(key: string): Promise<void>;
  find(key: string): UncertainPayment | undefined;
}

/**
 * Hands out a number for each quote request. Only the newest request may
 * show its quote; Edit and every field change cancel the one in flight.
 */
export interface QuoteSequencer {
  begin(): number;
  isCurrent(ticket: number): boolean;
  cancel(): void;
}

export function createQuoteSequencer(): QuoteSequencer {
  let current = 0;
  return {
    begin() {
      current += 1;
      return current;
    },
    isCurrent: (ticket) => ticket === current,
    cancel() {
      current += 1;
    },
  };
}

export type QuoteRun<TQuote> =
  { status: 'ready'; quote: TQuote } | { status: 'error'; message: string } | { status: 'stale' };

/** Run one quote request; a result that arrives after a newer request or an Edit is dropped. */
export async function runQuote<TQuote>(
  sequencer: QuoteSequencer,
  fetchQuote: () => Promise<TQuote>
): Promise<QuoteRun<TQuote>> {
  const ticket = sequencer.begin();
  try {
    const quote = await fetchQuote();
    if (!sequencer.isCurrent(ticket)) return { status: 'stale' };
    return { status: 'ready', quote };
  } catch (err) {
    if (!sequencer.isCurrent(ticket)) return { status: 'stale' };
    return {
      status: 'error',
      message: err instanceof Error ? err.message : 'Could not prepare this send.',
    };
  }
}

export type SignedRun =
  | { status: 'blocked'; key: string }
  | { status: 'auth'; auth: 'failed' | 'unavailable' }
  | { status: 'done'; key: string; result: SendResult };

async function recordIfUncertain(
  blocks: UncertainBlocks,
  key: string,
  result: SendResult
): Promise<void> {
  if (result.status !== 'uncertain') return;
  await blocks.record({
    key,
    pending: result.pending,
    feeDisplay: result.feeDisplay,
    reason: result.reason,
  });
}

/**
 * Sign and send exactly the quote on the review card. The block key comes
 * from the quote, so a form edited after the quote cannot change it.
 */
export async function runSend(params: {
  quote: SendQuote;
  blocks: UncertainBlocks;
  authenticate: () => Promise<AuthOutcome>;
  execute: (quote: SendQuote) => Promise<SendResult>;
}): Promise<SignedRun> {
  const key = quotePaymentKey(params.quote);
  if (params.blocks.find(key) !== undefined) return { status: 'blocked', key };
  const auth = await params.authenticate();
  if (auth !== 'passed') return { status: 'auth', auth };
  const result = await params.execute(params.quote);
  await recordIfUncertain(params.blocks, key, result);
  return { status: 'done', key, result };
}

/**
 * Send the same signed bytes again. Only an accepted answer lifts the block:
 * a refusal may mean the first broadcast already landed.
 */
export async function runRebroadcast(params: {
  key: string;
  blocks: UncertainBlocks;
  rebroadcast: (pending: PendingBroadcast, feeDisplay: string) => Promise<SendResult>;
}): Promise<SendResult | null> {
  const entry = params.blocks.find(params.key);
  if (entry === undefined) return null;
  const result = await params.rebroadcast(entry.pending, entry.feeDisplay);
  if (result.status === 'accepted') {
    await params.blocks.forget(params.key);
    return result;
  }
  const reason =
    result.status === 'uncertain'
      ? result.reason
      : `${REBROADCAST_REFUSED_MESSAGE} The node said: ${result.reason}`;
  await params.blocks.record({
    key: entry.key,
    pending: entry.pending,
    feeDisplay: entry.feeDisplay,
    reason,
  });
  if (result.status === 'uncertain') return result;
  return {
    status: 'uncertain',
    chain: result.chain,
    reason,
    pending: entry.pending,
    feeDisplay: entry.feeDisplay,
  };
}

/** Quote a protected coin move, unless an earlier move of that coin got no clear answer. */
export async function runMoveQuote(params: {
  outpoint: string;
  blocks: UncertainBlocks;
  sequencer: QuoteSequencer;
  fetchQuote: () => Promise<ProtectedCoinMoveQuote>;
}): Promise<QuoteRun<ProtectedCoinMoveQuote> | { status: 'blocked'; key: string }> {
  const key = moveKey(params.outpoint);
  if (params.blocks.find(key) !== undefined) return { status: 'blocked', key };
  return runQuote(params.sequencer, params.fetchQuote);
}

/** Sign and send the reviewed move, after the device check. */
export async function runMove(params: {
  quote: ProtectedCoinMoveQuote;
  blocks: UncertainBlocks;
  authenticate: () => Promise<AuthOutcome>;
  execute: (quote: ProtectedCoinMoveQuote) => Promise<SendResult>;
}): Promise<SignedRun> {
  const key = moveKey(params.quote.outpoint);
  if (params.blocks.find(key) !== undefined) return { status: 'blocked', key };
  const auth = await params.authenticate();
  if (auth !== 'passed') return { status: 'auth', auth };
  const result = await params.execute(params.quote);
  await recordIfUncertain(params.blocks, key, result);
  return { status: 'done', key, result };
}
