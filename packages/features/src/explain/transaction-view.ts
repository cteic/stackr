import {
  describeSats,
  formatInteger,
  type TransactionInput,
  type TransactionOutput,
  type TransactionSummary,
} from '@cteic/btc-hrt';
import { addressLookAlike, sameAddress, type OwnedAddress } from '../safety/address-lookalike.js';
import { textSafety } from '../safety/text-safety.js';
import { opReturnText } from './op-return.js';
import { hiddenWarning, locktimeBadge, networkBadge, plural } from './view-format.js';
import type {
  BadgeView,
  InputRowView,
  OutputRowView,
  TransactionView,
  ViewBase,
  WarningView,
} from './view-types.js';

function inputRow(input: TransactionInput, index: number): InputRowView {
  const notes: string[] = [];
  if (input.coinbase) notes.push('coinbase');
  if (input.signals_rbf) notes.push('signals RBF');
  if (input.relative_lock !== undefined) notes.push(input.relative_lock);
  notes.push(plural(input.witness_items, 'witness item'));
  return {
    index: String(index),
    outpoint: input.outpoint,
    sequence: `0x${input.sequence.toString(16).padStart(8, '0')}`,
    notes: notes.join(', '),
  };
}

function outputRow(
  output: TransactionOutput,
  index: number,
  owned: readonly OwnedAddress[],
): OutputRowView {
  const address = output.address ?? '';
  const isAddress = address !== '';
  const row: OutputRowView = {
    index: String(index),
    amount: describeSats(output.value_sats),
    destination: isAddress ? address : output.script_hex,
    isAddress,
    scriptType: output.script_type,
    copyName: `Copy ${isAddress ? 'address' : 'script'} of output ${String(index)}`,
  };
  const message = opReturnText(output.script_hex);
  if (message !== undefined) row.message = textSafety.inspect(message);
  if (!isAddress) return row;
  const owner = owned.find(entry => sameAddress(entry.address, address));
  if (owner !== undefined) return { ...row, owner: owner.label };
  const match = addressLookAlike.find(address, owned);
  if (match === undefined) return row;
  return {
    ...row,
    lookAlike: {
      label: match.owned.label,
      ownedAddress: match.owned.address,
      differing: match.differing,
    },
  };
}

function outputWarnings(outputs: readonly OutputRowView[]): WarningView[] {
  return outputs.flatMap(output => [
    ...(output.lookAlike === undefined
      ? []
      : [
          {
            id: `lookalike-${output.index}`,
            title: `Output ${output.index} imitates your address “${output.lookAlike.label}”`,
            body: 'It starts and ends like yours but is a different address. This is how address poisoning works: never copy an address from a transaction you did not make.',
          },
        ]),
    ...(output.message === undefined
      ? []
      : hiddenWarning(
          `message-${output.index}`,
          `Output ${output.index}’s message`,
          output.message,
        )),
  ]);
}

/**
 * The view for a decoded transaction. `owned` lists the user’s own Bitcoin
 * addresses: an output paying one carries its label, and an output imitating
 * one carries a warning.
 */
export function transactionView(
  transaction: TransactionSummary,
  base: ViewBase,
  owned: readonly OwnedAddress[],
): TransactionView {
  const outputs = transaction.outputs.map((output, index) => outputRow(output, index, owned));
  const badges: BadgeView[] = [
    networkBadge(transaction.network),
    { label: transaction.segwit ? 'Segwit' : 'Legacy', tone: 'default' },
    transaction.signals_rbf
      ? { label: 'Replaceable (RBF)', tone: 'warning' }
      : { label: 'Not replaceable', tone: 'default' },
  ];
  const lock = locktimeBadge(transaction.locktime_status);
  if (lock !== undefined) badges.push(lock);
  if (transaction.coinbase) badges.unshift({ label: 'Coinbase', tone: 'info' });
  const meaning = transaction.locktime_meaning;

  return {
    ...base,
    kind: 'transaction',
    heading: 'Bitcoin transaction',
    warnings: [...base.warnings, ...outputWarnings(outputs)],
    badges,
    total: describeSats(transaction.total_out_sats),
    facts: [
      {
        label: 'Fee',
        value: 'Not in the transaction',
        detail: 'A raw transaction does not carry the values of the outputs it spends.',
      },
      {
        label: 'Locktime',
        value: meaning.charAt(0).toUpperCase() + meaning.slice(1),
        detail: `nLockTime ${String(transaction.locktime)}`,
      },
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
    outputs,
  };
}
