/**
 * Turns a checked ExplainResult into display-ready values: the headline as
 * safe parts, badges, facts, the output and input tables, warnings and the
 * raw JSON. Components render these and compute nothing themselves.
 *
 * Every string a stranger controls (an invoice description, OP_RETURN text)
 * reaches the view as a SafeText, never as a plain string.
 */
import type { ExplainResult } from '@cteic/btc-hrt';
import type { OwnedAddress } from '../safety/address-lookalike.js';
import { classifyCharacter } from '../safety/text-safety.js';
import { headlineParts, plainHeadline } from './headline.js';
import { invoiceView } from './invoice-view.js';
import { transactionView } from './transaction-view.js';
import { plural } from './view-format.js';
import type { ExplainView, ViewBase } from './view-types.js';

/** Copies a JSON value with every object's keys in alphabetical order. */
function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, child]) => [key, sortKeys(child)]),
  );
}

/** A JSON string escape for one character, such as "\\u202e". Astral characters become a pair. */
function jsonEscape(character: string): string {
  return Array.from(
    { length: character.length },
    (_, index) => `\\u${character.charCodeAt(index).toString(16).padStart(4, '0')}`,
  ).join('');
}

/**
 * The result as indented JSON in a stable order. JSON.stringify escapes C0
 * controls but leaves format and bidi characters raw, so those are escaped
 * here too: the raw view cannot be spoofed either, and it stays valid JSON.
 */
export function rawJson(result: ExplainResult): string {
  const summary = result.kind === 'invoice' ? result.invoice : result.transaction;
  const json = JSON.stringify(
    { kind: result.kind, headline: result.headline, [result.kind]: sortKeys(summary) },
    null,
    2,
  );
  return json.replace(/[^\n\x20-\x7e]/gu, character =>
    classifyCharacter(character) === undefined ? character : jsonEscape(character),
  );
}

/**
 * The view for a checked result. `owned` lists the user's own Bitcoin
 * addresses: an output paying one carries its label, and an output imitating
 * one carries a warning.
 */
export function createExplainView(
  result: ExplainResult,
  owned: readonly OwnedAddress[] = [],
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
