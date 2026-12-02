import { describe, expect, it } from 'vitest';

import { messageForCode } from './error-messages.js';

describe('messageForCode', () => {
  it.each([
    ['empty_input', 'Nothing to decode'],
    ['unrecognised', 'Not an invoice or a transaction'],
    ['invalid_invoice', 'Invalid Lightning invoice'],
    ['unknown_network', 'Unknown network'],
    ['not_hex', 'Not valid hex'],
    ['invalid_tx', 'Invalid transaction'],
    ['missing_now', 'The page did not pass the time'],
    ['bad_argument', 'The page called the decoder wrongly'],
    ['out_of_range', 'A number is too large to show'],
    ['internal', 'The decoder hit an internal error'],
    ['bad_result', 'The decoder returned data the page does not trust'],
    ['not_found', 'The decoder is missing a function'],
    ['closed', 'The decoder has shut down'],
  ])('maps %s to "%s"', (code, title) => {
    expect(messageForCode(code).title).toBe(title);
  });

  it.each(['something_new', 'toString', '__proto__', ''])('falls back for %j', code => {
    expect(messageForCode(code).title).toBe('Could not decode');
  });
});
