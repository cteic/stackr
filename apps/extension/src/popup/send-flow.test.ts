import { describe, expect, it } from 'vitest';

import type { SendQuoteView } from '../messages.js';
import { canConfirmSend, stepForOutcome, type SendStep } from './send-flow.js';

const QUOTE: SendQuoteView = {
  quoteId: 'send-1',
  chain: 'btc',
  recipient: 'bc1p…',
  amountLabel: '0.001 BTC',
  feeLabel: '0.00000924 BTC (924 sats)',
  details: [],
  totalLabel: '0.00100924 BTC',
  protectionNotice: 'size rule only',
  requiresAcknowledgement: true,
};

describe('send flow', () => {
  it('needs the size-rule acknowledgement before Confirm is live', () => {
    const review: SendStep = { kind: 'review', quote: QUOTE };
    expect(canConfirmSend(review, false, false)).toBe(false);
    expect(canConfirmSend(review, true, false)).toBe(true);
    expect(canConfirmSend(review, true, true)).toBe(false);
    expect(
      canConfirmSend(
        { kind: 'review', quote: { ...QUOTE, requiresAcknowledgement: false } },
        false,
        false
      )
    ).toBe(true);
  });

  it('never offers Confirm again after an uncertain broadcast', () => {
    const step = stepForOutcome({
      status: 'uncertain',
      chain: 'btc',
      reason: 'no reply within 30s',
      retryId: 'send-2',
    });
    expect(step).toEqual({ kind: 'uncertain', reason: 'no reply within 30s', retryId: 'send-2' });
    expect(canConfirmSend(step, true, false)).toBe(false);
  });

  it('says a rejected send was not sent', () => {
    expect(stepForOutcome({ status: 'rejected', chain: 'eth', reason: 'nonce too low' })).toEqual({
      kind: 'rejected',
      reason: 'nonce too low',
    });
  });

  it('never offers Confirm after a refused re-send', () => {
    const step = stepForOutcome({
      status: 'possiblySent',
      chain: 'eth',
      reason: 'nonce too low',
      retryId: 'send-2',
    });
    expect(step).toEqual({ kind: 'possiblySent', reason: 'nonce too low', retryId: 'send-2' });
    expect(canConfirmSend(step, true, false)).toBe(false);
  });
});
