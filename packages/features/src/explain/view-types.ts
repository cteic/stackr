import type { AmountDisplay } from '@cteic/btc-hrt';

import type { DifferingRange } from '../safety/address-lookalike.js';
import type { SafeText } from '../safety/text-safety.js';
import type { HeadlinePart } from './headline.js';

export type Tone = 'default' | 'success' | 'warning' | 'error' | 'info';

export interface BadgeView {
  label: string;
  tone: Tone;
}

export interface FactView {
  label: string;
  value: string;
  detail?: string;
  safe?: SafeText;
}

export interface IdentifierView {
  label: string;
  value: string;
}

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
  label: string;
  ownedAddress: string;
  differing: DifferingRange[];
}

export interface OutputRowView {
  index: string;
  amount: AmountDisplay;
  destination: string;
  isAddress: boolean;
  scriptType: string;
  copyName: string;
  owner?: string;
  lookAlike?: LookAlikeView;
  message?: SafeText;
}

export interface ViewBase {
  heading: string;
  headline: HeadlinePart[];
  announcement: string;
  warnings: WarningView[];
  badges: BadgeView[];
  facts: FactView[];
  identifiers: IdentifierView[];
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
