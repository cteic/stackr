import type { ExplainResult } from '@cteic/btc-hrt';

import type { OwnedAddress } from '../safety/address-lookalike.js';
import { classifyCharacter } from '../safety/text-safety.js';
import { headlineParts, plainHeadline } from './headline.js';
import { invoiceView } from './invoice-view.js';
import { transactionView } from './transaction-view.js';
import { plural } from './view-format.js';
import type { ExplainView, ViewBase } from './view-types.js';

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, child]) => [key, sortKeys(child)])
  );
}

function jsonEscape(character: string): string {
  return Array.from(
    { length: character.length },
    (_, index) => `\\u${character.charCodeAt(index).toString(16).padStart(4, '0')}`
  ).join('');
}

export function rawJson(result: ExplainResult): string {
  const summary = result.kind === 'invoice' ? result.invoice : result.transaction;
  const json = JSON.stringify(
    { kind: result.kind, headline: result.headline, [result.kind]: sortKeys(summary) },
    null,
    2
  );
  return json.replace(/[^\n\x20-\x7e]/gu, (character) =>
    classifyCharacter(character) === undefined ? character : jsonEscape(character)
  );
}

export function createExplainView(
  result: ExplainResult,
  owned: readonly OwnedAddress[] = []
): ExplainView {
  const headline = headlineParts(result);
  const base: ViewBase = {
    heading: '',
    headline,
    announcement: plainHeadline(headline),
    warnings: [],
    badges: [],
    facts: [],
    identifiers: [],
    raw: rawJson(result),
  };
  const view =
    result.kind === 'invoice'
      ? invoiceView(result, base)
      : transactionView(result.transaction, base, owned);
  const count = view.warnings.length;
  if (count === 0) return view;
  return { ...view, announcement: `${view.announcement} ${plural(count, 'warning')} below.` };
}
