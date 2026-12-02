/**
 * Turns an error code from the Go module or the loader into words a person
 * can act on. The page branches on the code, never on Go's message text.
 * Go's message is still shown as detail, because it names the exact fault.
 */

export interface ErrorMessage {
  title: string;
  help: string;
}

const MESSAGES = new Map<string, ErrorMessage>(
  Object.entries({
    empty_input: {
      title: 'Nothing to decode',
      help: 'Paste a BOLT 11 invoice (it starts with lnbc, lntb, lntbs or lnbcrt) or a raw transaction in hex.',
    },
    unrecognised: {
      title: 'Not an invoice or a transaction',
      help: 'This page reads BOLT 11 invoices and raw transaction hex. Addresses, BOLT 12 offers and LNURLs are not supported.',
    },
    invalid_invoice: {
      title: 'Invalid Lightning invoice',
      help: 'The prefix looks like an invoice, but it failed BOLT 11 decoding or its signature check. Check it was copied in full.',
    },
    unknown_network: {
      title: 'Unknown network',
      help: 'Pick mainnet, testnet, signet or regtest for the address format.',
    },
    not_hex: {
      title: 'Not valid hex',
      help: 'A raw transaction is hex: the characters 0 to 9 and a to f, in pairs.',
    },
    invalid_tx: {
      title: 'Invalid transaction',
      help: 'The hex is not a complete, well-formed Bitcoin transaction. It may be cut short.',
    },
    missing_now: {
      title: 'The page did not pass the time',
      help: 'This is a bug in the page: it must pass the current time to check invoice expiry.',
    },
    bad_argument: {
      title: 'The page called the decoder wrongly',
      help: 'This is a bug in the page, not in your input.',
    },
    out_of_range: {
      title: 'A number is too large to show',
      help: 'The decoded data holds a number JavaScript cannot represent exactly, so the page refuses to round it.',
    },
    internal: {
      title: 'The decoder hit an internal error',
      help: 'The Go module recovered from a crash. Try again, and report the input if it repeats.',
    },
    bad_result: {
      title: 'The decoder returned data the page does not trust',
      help: 'The result failed the type check at the WebAssembly boundary. The module and the page may be out of step: rebuild both.',
    },
    not_found: {
      title: 'The decoder is missing a function',
      help: 'The WebAssembly module does not export explain. Rebuild it with the decoder build script.',
    },
    closed: {
      title: 'The decoder has shut down',
      help: 'Reload the page to start it again.',
    },
  }),
);

const FALLBACK: ErrorMessage = {
  title: 'Could not decode',
  help: 'The decoder returned an error this page does not know.',
};

export function messageForCode(code: string): ErrorMessage {
  return MESSAGES.get(code) ?? FALLBACK;
}
