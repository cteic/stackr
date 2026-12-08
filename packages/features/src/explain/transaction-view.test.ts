import { describe, expect, it } from 'vitest';
import type { TransactionOutput, TransactionSummary } from '@cteic/btc-hrt';
import { transactionView } from './transaction-view.js';
import type { ViewBase } from './view-types.js';
import { SEGWIT } from './test-support/results.js';

const BASE: ViewBase = {
  heading: '',
  headline: [],
  announcement: '',
  warnings: [],
  badges: [],
  facts: [],
  identifiers: [],
  raw: '',
};

const [FIRST_OUTPUT, SECOND_OUTPUT] = SEGWIT.transaction.outputs;
const PAID = FIRST_OUTPUT?.address ?? '';

/** The same address with its middle changed and its ends kept: a poisoning look-alike. */
const LOOKALIKE = `${PAID.slice(0, 5)}${'z'.repeat(PAID.length - 9)}${PAID.slice(-4)}`;

function withOutputs(outputs: TransactionOutput[]): TransactionSummary {
  return { ...SEGWIT.transaction, outputs };
}

function hex(text: string): string {
  return Array.from(new TextEncoder().encode(text), byte =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

describe('transactionView', () => {
  it('shows totals, badges and both tables from a real decode', () => {
    const view = transactionView(SEGWIT.transaction, BASE, []);

    expect(view.total.sats).toBe('999,996,600 sats');
    expect(view.badges.map(badge => badge.label)).toEqual([
      'mainnet',
      'Segwit',
      'Not replaceable',
      'Height lock',
    ]);
    expect(view.outputs).toHaveLength(2);
    expect(view.inputs[0]?.sequence).toBe('0xfffffffe');
    expect(view.warnings).toEqual([]);
  });

  it('labels an output that pays one of the user’s addresses', () => {
    const view = transactionView(SEGWIT.transaction, BASE, [
      { address: PAID, label: 'Cold storage' },
    ]);

    expect(view.outputs[0]?.owner).toBe('Cold storage');
    expect(view.outputs[1]?.owner).toBeUndefined();
  });

  it('warns about an output that imitates one of the user’s addresses', () => {
    const outputs = [{ ...(FIRST_OUTPUT ?? SECOND_OUTPUT), address: LOOKALIKE }];
    const view = transactionView(withOutputs(outputs), BASE, [
      { address: PAID, label: 'Cold storage' },
    ]);

    expect(view.outputs[0]?.owner).toBeUndefined();
    expect(view.outputs[0]?.lookAlike).toMatchObject({
      label: 'Cold storage',
      ownedAddress: PAID,
    });
    expect(view.warnings[0]?.title).toBe('Output 0 imitates your address “Cold storage”');
  });

  it('shows OP_RETURN text as safe text and warns about hidden characters', () => {
    const message = 'pay\u202Eme';
    const script = `6a${new TextEncoder().encode(message).length.toString(16).padStart(2, '0')}${hex(message)}`;
    const view = transactionView(
      withOutputs([
        { value_sats: '0', script_hex: script, script_type: 'OP_RETURN data (unspendable)' },
      ]),
      BASE,
      [],
    );

    const [output] = view.outputs;
    expect(output?.isAddress).toBe(false);
    expect(output?.destination).toBe(script);
    expect(output?.message?.plain).toBe('pay[U+202E right-to-left override]me');
    expect(view.warnings[0]).toMatchObject({
      id: 'message-0',
      title: 'Output 0’s message contains 1 hidden character',
    });
  });

  it('badges a pending timelock and a coinbase', () => {
    const view = transactionView(
      { ...SEGWIT.transaction, locktime_status: 'pending', coinbase: true },
      BASE,
      [],
    );

    expect(view.badges[0]?.label).toBe('Coinbase');
    expect(view.badges.at(-1)?.label).toBe('Time-locked');
  });
});
