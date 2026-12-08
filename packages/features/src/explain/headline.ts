/**
 * The decoder's headline, split so the untrusted part can be shown safely.
 *
 * Go builds an invoice headline from signed fields, and one of them is the
 * description a stranger wrote: `Pay 250,000 sats to 03e715...d9ad for
 * "1 cup coffee". Expired 1 Jun 2017.` Go turns its control characters and
 * spaces into plain spaces, but format characters such as a right-to-left
 * override pass through. So the headline is never shown as one string: the
 * quoted description becomes its own part, checked by the text safety seam.
 */
import type { ExplainResult } from '@cteic/btc-hrt';
import { textSafety, type SafeText } from '../safety/text-safety.js';

export type HeadlinePart = { kind: 'text'; text: string } | { kind: 'untrusted'; safe: SafeText };

const DESCRIPTION_START = ' for "';
const DESCRIPTION_END = '". ';

interface SplitHeadline {
  before: string;
  quoted: string;
  after: string;
}

/**
 * Finds the quoted description. The amount and the shortened payee before it
 * never contain `for "`, and the expiry sentence after it never contains `". `,
 * so the first opening and the last closing bound the quote even when the
 * description itself contains quotes.
 */
function splitInvoiceHeadline(headline: string): SplitHeadline | undefined {
  const start = headline.indexOf(DESCRIPTION_START);
  const end = headline.lastIndexOf(DESCRIPTION_END);
  if (start === -1 || end === -1 || end < start + DESCRIPTION_START.length) return undefined;
  return {
    before: headline.slice(0, start),
    quoted: headline.slice(start + DESCRIPTION_START.length, end),
    after: headline.slice(end + 1),
  };
}

function hasDescription(result: ExplainResult): boolean {
  return result.kind === 'invoice' && (result.invoice.description ?? '').trim() !== '';
}

/**
 * The headline as parts. Without a description every part is decoder text,
 * still checked, because a module that is out of step could put anything in it.
 */
export function headlineParts(result: ExplainResult): HeadlinePart[] {
  const split = hasDescription(result) ? splitInvoiceHeadline(result.headline) : undefined;
  if (split === undefined) return [decoderPart(result.headline)];
  return [
    decoderPart(`${split.before} for “`),
    { kind: 'untrusted', safe: textSafety.inspect(split.quoted) },
    decoderPart(`”${split.after}`),
  ];
}

function decoderPart(text: string): HeadlinePart {
  const safe = textSafety.inspect(text);
  return safe.hiddenCount === 0 ? { kind: 'text', text } : { kind: 'untrusted', safe };
}

/** The headline as one plain string, with every hidden character spelled out. */
export function plainHeadline(parts: readonly HeadlinePart[]): string {
  return parts.map(part => (part.kind === 'text' ? part.text : part.safe.plain)).join('');
}

/**
 * The headline with the description taken out, for places that must not carry
 * a stranger's words in a summary line, such as a tool result an AI model reads.
 * Returns undefined when the headline does not have the expected shape, so the
 * caller can fall back to a sentence of its own.
 */
export function headlineWithoutDescription(result: ExplainResult): string | undefined {
  if (!hasDescription(result)) {
    return textSafety.inspect(result.headline).hiddenCount === 0 ? result.headline : undefined;
  }
  const split = splitInvoiceHeadline(result.headline);
  if (split === undefined) return undefined;
  return `${split.before}, with a description from the payee${split.after}`;
}
