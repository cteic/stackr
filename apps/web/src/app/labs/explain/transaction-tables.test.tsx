import { createExplainView, type TransactionView } from '@stackr/features/explain';
import type { OwnedAddress } from '@stackr/features/safety';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import type { TransactionResult } from '@cteic/btc-hrt';

import { InputsTable, OutputsTable, truncateMiddle } from './transaction-tables';

const OWNED = '1Fyxts6r24DpEieygQiNnWxUdb18ANa5p7';
const LOOKALIKE = '1FyxtzzzzzzzzzzzzzzzzzzzzzzzzNa5p7';

const TRANSACTION: TransactionResult = {
  kind: 'transaction',
  headline: 'Moves 2 BTC from 1 input to 2 outputs.',
  transaction: {
    network: 'mainnet',
    txid: 'a'.repeat(64),
    wtxid: 'b'.repeat(64),
    version: 2,
    locktime: 0,
    locktime_meaning: 'no locktime',
    locktime_status: 'none',
    coinbase: false,
    segwit: false,
    size_bytes: 200,
    stripped_bytes: 200,
    weight: 800,
    vsize: 200,
    signals_rbf: false,
    inputs: [
      {
        outpoint: `${'c'.repeat(64)}:0`,
        sequence: 0xffffffff,
        signals_rbf: false,
        witness_items: 0,
        coinbase: false,
      },
    ],
    outputs: [
      {
        value_sats: '100000000',
        script_hex: '76a9',
        script_type: 'P2PKH (legacy)',
        address: OWNED,
      },
      {
        value_sats: '100000000',
        script_hex: '76a9',
        script_type: 'P2PKH (legacy)',
        address: LOOKALIKE,
      },
    ],
    total_out_sats: '200000000',
  },
};

function transactionView(owned: readonly OwnedAddress[] = []): TransactionView {
  const view = createExplainView(TRANSACTION, owned);
  if (view.kind !== 'transaction') throw new Error('expected a transaction view');
  return view;
}

afterEach(cleanup);

describe('OutputsTable', () => {
  it('marks the user’s output and flags the look-alike', () => {
    render(
      <OutputsTable
        outputs={transactionView([{ address: OWNED, label: 'Cold storage' }]).outputs}
      />
    );

    expect(screen.getByText('Yours: Cold storage')).toBeTruthy();
    expect(screen.getByText('Look-alike of Cold storage')).toBeTruthy();
    expect(screen.getAllByText('zzzzzzzzzzzzzzzzzzzzzzzz').length).toBeGreaterThan(0);
  });

  it('shortens a plain destination and keeps the full value in its title', () => {
    render(<OutputsTable outputs={transactionView().outputs} />);

    expect(screen.getByTitle(OWNED).textContent).toBe(truncateMiddle(OWNED));
  });
});

describe('InputsTable', () => {
  it('shortens the outpoint and offers to copy it', () => {
    render(<InputsTable inputs={transactionView().inputs} />);

    expect(screen.getByTitle(`${'c'.repeat(64)}:0`).textContent).toBe('cccccccccc…cccccc:0');
    expect(screen.getByLabelText('Copy outpoint of input 0')).toBeTruthy();
  });
});

describe('truncateMiddle', () => {
  it('keeps short values and shortens long ones', () => {
    expect(truncateMiddle('short')).toBe('short');
    expect(truncateMiddle('a'.repeat(30))).toBe('aaaaaaaa…aaaaaa');
  });
});
