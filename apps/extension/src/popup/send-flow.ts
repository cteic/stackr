import type { SendOutcomeView, SendQuoteView } from '../messages.js';

export type SendStep =
  | { kind: 'form' }
  | { kind: 'review'; quote: SendQuoteView }
  | { kind: 'sent'; txid: string; feeLabel: string; chain: SendOutcomeView['chain'] }
  | { kind: 'rejected'; reason: string }
  | { kind: 'uncertain'; reason: string; retryId: string }
  | { kind: 'possiblySent'; reason: string; retryId: string };

/** The screen to show after a broadcast attempt. */
export function stepForOutcome(outcome: SendOutcomeView): SendStep {
  switch (outcome.status) {
    case 'accepted':
      return {
        kind: 'sent',
        txid: outcome.txid,
        feeLabel: outcome.feeLabel,
        chain: outcome.chain,
      };
    case 'rejected':
      return { kind: 'rejected', reason: outcome.reason };
    case 'uncertain':
      return { kind: 'uncertain', reason: outcome.reason, retryId: outcome.retryId };
    case 'possiblySent':
      return { kind: 'possiblySent', reason: outcome.reason, retryId: outcome.retryId };
  }
}

/**
 * Confirm is live only on the review screen, while nothing is in flight, and,
 * when the quote rests on the size rule, after the user ticks the notice.
 */
export function canConfirmSend(step: SendStep, acknowledged: boolean, busy: boolean): boolean {
  if (step.kind !== 'review' || busy) return false;
  return !step.quote.requiresAcknowledgement || acknowledged;
}
