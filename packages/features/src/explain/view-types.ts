/** The display-ready shapes the explain views produce. Components render these as they are. */
import type { AmountDisplay } from '@cteic/btc-hrt';
import type { DifferingRange } from '../safety/address-lookalike.js';
import type { SafeText } from '../safety/text-safety.js';
import type { HeadlinePart } from './headline.js';

/** Matches the tones of the UI library's Badge, without importing UI code. */
export type Tone = 'default' | 'success' | 'warning' | 'error' | 'info';

export interface BadgeView {
  label: string;
  tone: Tone;
}

/** A label and value, with an optional quieter line. `safe` replaces `value` for untrusted text. */
export interface FactView {
  label: string;
  value: string;
  detail?: string;
  safe?: SafeText;
}

/** A hash, key or address: shown in a monospace font with a copy button. */
export interface IdentifierView {
  label: string;
  value: string;
}

/** Something the reader must not miss, shown above the details. */
export interface WarningView {
  id: string;
  title: string;
  body: string;
}

export interface InputRowView {
  index: string;
  outpoint: string;
  sequence: string;
  notes: string;
}

export interface LookAlikeView {
  /** The label of the owned address this one imitates. */
  label: string;
  ownedAddress: string;
  differing: DifferingRange[];
}

export interface OutputRowView {
  index: string;
  amount: AmountDisplay;
  /** The address, or the script hex when the output has no address. */
  destination: string;
  isAddress: boolean;
  scriptType: string;
  copyName: string;
  /** The label of the user's own wallet at this address. */
  owner?: string;
  /** Set when the address imitates one of the user's but is not it. */
  lookAlike?: LookAlikeView;
  /** OP_RETURN data that decodes as text. Untrusted. */
  message?: SafeText;
}

export interface ViewBase {
  heading: string;
  headline: HeadlinePart[];
  /** The headline as one string, with hidden characters spelled out, for the live region. */
  announcement: string;
  warnings: WarningView[];
  badges: BadgeView[];
  facts: FactView[];
  identifiers: IdentifierView[];
  /** The checked result as indented JSON, for the raw disclosure. */
  raw: string;
}

export interface InvoiceView extends ViewBase {
  kind: 'invoice';
  amount: AmountDisplay | undefined;
  features: string[];
}

export interface TransactionView extends ViewBase {
  kind: 'transaction';
  total: AmountDisplay;
  inputs: InputRowView[];
  outputs: OutputRowView[];
}

export type ExplainView = InvoiceView | TransactionView;
