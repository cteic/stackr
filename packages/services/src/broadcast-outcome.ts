/**
 * Typed broadcast results. A send that has been signed ends in one of three
 * states, and each needs a different screen:
 *
 * - `accepted`: the node returned a transaction ID.
 * - `rejected`: the node definitely refused the transaction (a 4xx with a
 *   reject reason, such as dust or insufficient funds). Nothing was sent, so
 *   the user can fix the input and try again.
 * - `uncertain`: no definite answer (network error, timeout, 5xx, or a reply
 *   that could not be read). The transaction may already be in the mempool.
 *   `signed` carries the exact signed bytes, so the app re-broadcasts the same
 *   transaction instead of building and signing a second one.
 */
export type BroadcastOutcome<TSigned> =
  | { status: 'accepted'; txid: string }
  | { status: 'rejected'; reason: string; httpStatus?: number; txid?: string }
  | { status: 'uncertain'; reason: string; signed: TSigned };

/** Thrown by the legacy `broadcast*Tx` functions; carries the typed outcome. */
export class BroadcastOutcomeError<TSigned = unknown> extends Error {
  readonly outcome: Exclude<BroadcastOutcome<TSigned>, { status: 'accepted' }>;

  constructor(outcome: Exclude<BroadcastOutcome<TSigned>, { status: 'accepted' }>) {
    super(outcome.reason);
    this.name = 'BroadcastOutcomeError';
    this.outcome = outcome;
  }
}

export function isBroadcastOutcomeError(value: unknown): value is BroadcastOutcomeError {
  return value instanceof BroadcastOutcomeError;
}

/** Thirty seconds: long enough for a slow node, short enough that the user is not left waiting. */
export const BROADCAST_TIMEOUT_MS = 30_000;

export type BroadcastHttpResult =
  | { kind: 'response'; ok: boolean; status: number; statusText: string; text: string }
  | { kind: 'network'; reason: string };

/** POST once with a deadline. Never throws: a failure is reported as `network`. */
export async function postForBroadcast(
  url: string,
  init: { headers: Record<string, string>; body: BodyInit },
  timeoutMs: number = BROADCAST_TIMEOUT_MS
): Promise<BroadcastHttpResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: init.headers,
      body: init.body,
      signal: controller.signal,
    });
    const text = await res.text();
    return { kind: 'response', ok: res.ok, status: res.status, statusText: res.statusText, text };
  } catch (err) {
    if (controller.signal.aborted) {
      return { kind: 'network', reason: `no reply within ${timeoutMs / 1000}s` };
    }
    return { kind: 'network', reason: err instanceof Error ? err.message : 'network error' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 5xx, 408 and 429 say nothing about whether the node kept the transaction,
 * so the same bytes must be re-broadcast rather than replaced.
 */
export function isUncertainHttpStatus(status: number): boolean {
  return status >= 500 || status === 408 || status === 429;
}

/** Node replies that mean the transaction is already known: it was probably sent. */
export const ALREADY_KNOWN_PATTERN =
  /already known|already in (?:the )?(?:mempool|utxo set|block ?chain)|txn-already|already been processed|\bknown transaction/i;

/**
 * The result of sending the same signed bytes a second time. It is never
 * `rejected`: a node that refuses a repeat may be refusing it because the
 * first one landed (a spent input, a used nonce, an expired blockhash), so a
 * refusal here must never lead the app to build and sign a new transaction.
 */
export type RebroadcastOutcome<TSigned> = Exclude<
  BroadcastOutcome<TSigned>,
  { status: 'rejected' }
>;

export const REBROADCAST_CHECK_ACTIVITY =
  'The first send may already have gone through. Check your activity before sending again.';

/** Turn a refusal of a repeated broadcast into an uncertain result. */
export function toRebroadcastOutcome<TSigned>(
  outcome: BroadcastOutcome<TSigned>,
  signed: TSigned
): RebroadcastOutcome<TSigned> {
  if (outcome.status !== 'rejected') return outcome;
  return {
    status: 'uncertain',
    reason: `${outcome.reason}. ${REBROADCAST_CHECK_ACTIVITY}`,
    signed,
  };
}

/** GET once with a deadline. Never throws: a failure is reported as `network`. */
export async function getForBroadcastCheck(
  url: string,
  timeoutMs: number = BROADCAST_TIMEOUT_MS
): Promise<BroadcastHttpResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    const text = await res.text();
    return { kind: 'response', ok: res.ok, status: res.status, statusText: res.statusText, text };
  } catch (err) {
    if (controller.signal.aborted) {
      return { kind: 'network', reason: `no reply within ${timeoutMs / 1000}s` };
    }
    return { kind: 'network', reason: err instanceof Error ? err.message : 'network error' };
  } finally {
    clearTimeout(timer);
  }
}

/** Parse a reply body as JSON without throwing. */
export function parseJsonText(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function unwrapBroadcastOutcome<TSigned>(outcome: BroadcastOutcome<TSigned>): {
  txid: string;
} {
  if (outcome.status === 'accepted') return { txid: outcome.txid };
  throw new BroadcastOutcomeError(outcome);
}
