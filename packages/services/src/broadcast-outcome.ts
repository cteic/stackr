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
  /already known|already in (?:the )?block ?chain|txn-already|already been processed|known transaction/i;

export function unwrapBroadcastOutcome<TSigned>(outcome: BroadcastOutcome<TSigned>): {
  txid: string;
} {
  if (outcome.status === 'accepted') return { txid: outcome.txid };
  throw new BroadcastOutcomeError(outcome);
}
