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
  return safe.hiddenCount === 0 && !safe.truncated
    ? { kind: 'text', text }
    : { kind: 'untrusted', safe };
}

export function plainHeadline(parts: readonly HeadlinePart[]): string {
  return parts.map((part) => (part.kind === 'text' ? part.text : part.safe.plain)).join('');
}

export function headlineWithoutDescription(result: ExplainResult): string | undefined {
  if (!hasDescription(result)) {
    const safe = textSafety.inspect(result.headline);
    return safe.hiddenCount === 0 && !safe.truncated ? result.headline : undefined;
  }
  const split = splitInvoiceHeadline(result.headline);
  if (split === undefined) return undefined;
  return `${split.before}, with a description from the payee${split.after}`;
}
