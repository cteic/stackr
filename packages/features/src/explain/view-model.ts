/**
 * Turns a checked ExplainResult into display-ready values: badge labels and
 * tones, formatted amounts, dates and rows. Components render these and
 * compute nothing themselves.
 */
import { describeMsat, describeSats, formatInteger, type AmountDisplay } from './amount.js';
import type {
  ExplainResult,
  InvoiceSummary,
  LockStatus,
  TransactionInput,
  TransactionOutput,
  TransactionSummary,
} from './explain-result.js';

/** Matches the tones of the UI library's Badge, without importing UI code into lib. */
export type Tone = 'default' | 'success' | 'warning' | 'error' | 'info';

export interface BadgeView {
  label: string;
  tone: Tone;
}

/** A plain label and value, such as "Created" and a date, with an optional quieter second line. */
export interface FactView {
  label: string;
  value: string;
  detail?: string;
}

/** A hash, key or address: shown in a monospace font with a copy button. */
export interface IdentifierView {
  label: string;
  value: string;
}

export interface InvoiceView {
  kind: 'invoice';
  heading: string;
  /** The sentence from Go that leads the result. */
  headline: string;
  /** The checked result as indented JSON, for the raw disclosure. */
  raw: string;
  network: string;
  expired: boolean;
  badges: BadgeView[];
  amount: AmountDisplay | undefined;
  facts: FactView[];
  identifiers: IdentifierView[];
  features: string[];
}

export interface InputRowView {
  index: string;
  outpoint: string;
  sequence: string;
  notes: string;
}

export interface OutputRowView {
  index: string;
  amount: AmountDisplay;
  destination: string;
  /** True when destination is an address, false when it is raw script hex. */
  isAddress: boolean;
  scriptType: string;
  /** The copy button's visible text, and its accessible name, which starts with that text. */
  copyLabel: string;
  copyName: string;
  /** The label of the user's own wallet at this address, when it is one of theirs. */
  owner?: string;
}

export interface TransactionView {
  kind: 'transaction';
  heading: string;
  headline: string;
  raw: string;
  badges: BadgeView[];
  total: AmountDisplay;
  facts: FactView[];
  identifiers: IdentifierView[];
  inputs: InputRowView[];
  outputs: OutputRowView[];
}

export type ResultView = InvoiceView | TransactionView;

export function networkBadge(network: string): BadgeView {
  return { label: network, tone: network === 'mainnet' ? 'warning' : 'info' };
}

export function expiryBadge(expired: boolean): BadgeView {
  return expired ? { label: 'Expired', tone: 'error' } : { label: 'Not expired', tone: 'success' };
}

export function rbfBadge(signalsRbf: boolean): BadgeView {
  return signalsRbf
    ? { label: 'Replaceable (RBF)', tone: 'warning' }
    : { label: 'Not replaceable', tone: 'default' };
}

/** "2017-06-01T10:57:38Z" becomes "2017-06-01 10:57:38 UTC". No locale, no clock. */
export function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${date.toISOString().slice(0, 19).replace('T', ' ')} UTC`;
}

const DURATION_UNITS: readonly (readonly [number, string])[] = [
  [86_400 * 7, 'week'],
  [86_400, 'day'],
  [3600, 'hour'],
  [60, 'minute'],
];

/** Picks the largest unit that divides the seconds exactly: 3600 is "1 hour". */
export function formatDuration(seconds: number): string {
  const unit = DURATION_UNITS.find(([size]) => seconds > 0 && seconds % size === 0);
  const [size, name] = unit ?? [1, 'second'];
  const count = seconds / size;
  return `${formatInteger(BigInt(count))} ${name}${count === 1 ? '' : 's'}`;
}

export function formatSequence(sequence: number): string {
  return `0x${sequence.toString(16).padStart(8, '0')}`;
}

function plural(count: number, noun: string): string {
  return `${formatInteger(BigInt(count))} ${noun}${count === 1 ? '' : 's'}`;
}

function routingFact(invoice: InvoiceSummary): FactView {
  const routes =
    invoice.route_hints === 0 ? 'No private routes' : plural(invoice.route_hints, 'private route');
  const blinded =
    invoice.blinded_paths > 0 ? `, ${plural(invoice.blinded_paths, 'blinded path')}` : '';
  return {
    label: 'Routing',
    value: `${routes}${blinded}`,
    detail: `Final hop time lock at least ${plural(invoice.min_final_cltv_delta, 'block')}`,
  };
}

/** Four facts, so the grid fills one row on a wide screen. */
function invoiceFacts(invoice: InvoiceSummary): FactView[] {
  const description =
    invoice.description === undefined
      ? { label: 'Description', value: 'Hashed', detail: 'Only its SHA-256 is in the invoice' }
      : { label: 'Description', value: invoice.description || '(empty)' };
  return [
    description,
    {
      label: 'Expires',
      value: formatTimestamp(invoice.expires_at),
      detail: `${formatDuration(invoice.expiry_seconds)} after creation at ${formatTimestamp(invoice.created_at)}`,
    },
    routingFact(invoice),
  ];
}

function invoiceIdentifiers(invoice: InvoiceSummary): IdentifierView[] {
  const identifiers: IdentifierView[] = [
    { label: 'Payment hash', value: invoice.payment_hash },
    { label: 'Payee node', value: invoice.payee },
  ];
  if (invoice.description_hash !== undefined) {
    identifiers.push({ label: 'Description hash', value: invoice.description_hash });
  }
  if (invoice.fallback_address !== undefined) {
    identifiers.push({ label: 'On-chain fallback', value: invoice.fallback_address });
  }
  return identifiers;
}

export function invoiceView(invoice: InvoiceSummary, headline = '', raw = ''): InvoiceView {
  return {
    kind: 'invoice',
    heading: 'Lightning invoice',
    headline,
    raw,
    network: invoice.network,
    expired: invoice.expired,
    badges: [networkBadge(invoice.network), expiryBadge(invoice.expired)],
    amount: invoice.amount_msat === undefined ? undefined : describeMsat(invoice.amount_msat),
    facts: invoiceFacts(invoice),
    identifiers: invoiceIdentifiers(invoice),
    features: invoice.features.map(
      feature =>
        `${feature.name} (bit ${String(feature.bit)}, ${feature.required ? 'required' : 'optional'})`,
    ),
  };
}

function inputNotes(input: TransactionInput): string {
  const notes: string[] = [];
  if (input.coinbase) notes.push('coinbase');
  if (input.signals_rbf) notes.push('signals RBF');
  if (input.relative_lock !== undefined) notes.push(input.relative_lock);
  notes.push(plural(input.witness_items, 'witness item'));
  return notes.join(', ');
}

function inputRow(input: TransactionInput, index: number): InputRowView {
  return {
    index: String(index),
    outpoint: input.outpoint,
    sequence: formatSequence(input.sequence),
    notes: inputNotes(input),
  };
}

/** A Bitcoin address the user already tracks, with the label they gave it. */
export interface OwnedAddress {
  address: string;
  label: string;
}

/**
 * Compares Bitcoin addresses the way the encodings allow. Bech32 and bech32m
 * (bc1, tb1, bcrt1) are case-insensitive, so they compare in lower case.
 * Base58 (legacy and P2SH) is case-sensitive, so it compares as written.
 */
export function bitcoinAddressKey(address: string): string {
  return /^(bc|tb|bcrt)1/i.test(address) ? address.toLowerCase() : address;
}

/** Maps each owned address key to its label. The first label for a key wins. */
export function ownedAddressIndex(owned: readonly OwnedAddress[]): Map<string, string> {
  const index = new Map<string, string>();
  for (const { address, label } of owned) {
    const key = bitcoinAddressKey(address.trim());
    if (key !== '' && !index.has(key)) index.set(key, label);
  }
  return index;
}

function outputRow(
  output: TransactionOutput,
  index: number,
  owners: ReadonlyMap<string, string>,
): OutputRowView {
  const isAddress = output.address !== undefined && output.address !== '';
  const copyLabel = isAddress ? 'Copy address' : 'Copy script';
  return {
    index: String(index),
    amount: describeSats(output.value_sats),
    destination: isAddress ? (output.address ?? '') : output.script_hex,
    isAddress,
    scriptType: output.script_type,
    copyLabel,
    copyName: `${copyLabel} of output ${String(index)}`,
    ...(isAddress ? ownerOf(output.address ?? '', owners) : {}),
  };
}

function ownerOf(address: string, owners: ReadonlyMap<string, string>): { owner?: string } {
  const owner = owners.get(bitcoinAddressKey(address));
  return owner === undefined ? {} : { owner };
}

/** Capitalises the first letter, so a clause from Go can stand as a value. */
export function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * A badge for a locktime that matters to a reader. A lock that is off,
 * absent or already passed gets none: it does not delay the transaction.
 * A height lock is labelled without claiming it is in force, because the
 * current block height is not known from the raw bytes.
 */
export function locktimeBadge(status: LockStatus): BadgeView | undefined {
  if (status === 'pending') return { label: 'Time-locked', tone: 'warning' };
  if (status === 'height') return { label: 'Height lock', tone: 'info' };
  return undefined;
}

/** The locktime as a fact: Go's sentence, which already judges it against the clock. */
export function locktimeFact(transaction: TransactionSummary): FactView {
  return {
    label: 'Locktime',
    value: capitalise(transaction.locktime_meaning),
    detail: `nLockTime ${String(transaction.locktime)}`,
  };
}

export function transactionView(
  transaction: TransactionSummary,
  headline = '',
  raw = '',
  owned: readonly OwnedAddress[] = [],
): TransactionView {
  const owners = ownedAddressIndex(owned);
  const badges: BadgeView[] = [
    networkBadge(transaction.network),
    { label: transaction.segwit ? 'Segwit' : 'Legacy', tone: 'default' },
    rbfBadge(transaction.signals_rbf),
  ];
  const lock = locktimeBadge(transaction.locktime_status);
  if (lock !== undefined) badges.push(lock);
  if (transaction.coinbase) badges.unshift({ label: 'Coinbase', tone: 'info' });

  return {
    kind: 'transaction',
    heading: 'Bitcoin transaction',
    headline,
    raw,
    badges,
    total: describeSats(transaction.total_out_sats),
    facts: [
      {
        label: 'Fee',
        value: 'Not in the transaction',
        detail: 'A raw transaction does not carry the values of the outputs it spends.',
      },
      locktimeFact(transaction),
      {
        label: 'Size',
        value: `${formatInteger(BigInt(transaction.vsize))} vbytes`,
        detail: `${plural(transaction.size_bytes, 'byte')}, weight ${formatInteger(BigInt(transaction.weight))}, version ${String(transaction.version)}`,
      },
    ],
    identifiers: [
      { label: 'TXID', value: transaction.txid },
      { label: 'WTXID', value: transaction.wtxid },
    ],
    inputs: transaction.inputs.map(inputRow),
    outputs: transaction.outputs.map((output, index) => outputRow(output, index, owners)),
  };
}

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

/**
 * The result as indented JSON in a stable order: kind and headline first,
 * then the summary with sorted keys. Go builds the object from a map, so its
 * own key order changes from call to call.
 */
export function rawJson(result: ExplainResult): string {
  const summary = result.kind === 'invoice' ? result.invoice : result.transaction;
  return JSON.stringify(
    { kind: result.kind, headline: result.headline, [result.kind]: sortKeys(summary) },
    null,
    2,
  );
}

/**
 * The view for a checked result. owned lists the user's own Bitcoin addresses:
 * a transaction output paying one of them carries that wallet's label.
 */
export function resultView(result: ExplainResult, owned: readonly OwnedAddress[] = []): ResultView {
  const raw = rawJson(result);
  return result.kind === 'invoice'
    ? invoiceView(result.invoice, result.headline, raw)
    : transactionView(result.transaction, result.headline, raw, owned);
}

/** What the polite live region says: the headline, so a screen reader hears the outcome. */
export function announce(view: ResultView): string {
  if (view.headline !== '') return view.headline;
  if (view.kind === 'invoice') {
    const amount = view.amount === undefined ? 'any amount' : view.amount.sats;
    const status = view.expired ? 'expired' : 'not expired';
    return `Decoded a Lightning invoice on ${view.network} for ${amount}, ${status}.`;
  }
  return `Decoded a Bitcoin transaction with ${plural(view.inputs.length, 'input')} and ${plural(view.outputs.length, 'output')}, paying ${view.total.sats} in total.`;
}
