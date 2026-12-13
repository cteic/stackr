import { createExplainView } from '@stackr/features/explain';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import type { InvoiceResult, TransactionResult } from '@cteic/btc-hrt';

import { ExplainResult } from './explain-result';

const OWNED = '1Fyxts6r24DpEieygQiNnWxUdb18ANa5p7';
const LOOKALIKE = '1FyxtzzzzzzzzzzzzzzzzzzzzzzzzNa5p7';

const INVOICE: InvoiceResult = {
  kind: 'invoice',
  headline: 'Pay 250,000 sats to 03e715...d9ad for "refund\u202E01". Expired 1 Jun 2017.',
  invoice: {
    network: 'mainnet',
    amount_msat: '250000000',
    description: 'refund\u202E01',
    payment_hash: '0001020304050607080900010203040506070809000102030405060708090102',
    payee: '03e7156ae33b0a208d0744199163177e909e80176e55d97a2f221ede0f934dd9ad',
    created_at: '2017-06-01T10:57:38Z',
    expiry_seconds: 60,
    expires_at: '2017-06-01T10:58:38Z',
    expired: true,
    min_final_cltv_delta: 18,
    route_hints: 0,
    blinded_paths: 0,
    features: [{ bit: 14, name: 'payment-secret', required: true }],
  },
};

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

afterEach(cleanup);

describe('ExplainResult', () => {
  it('shows a hidden character in the headline as a labelled marker, not as text', () => {
    render(<ExplainResult view={createExplainView(INVOICE)} />);

    const headline = screen.getByTestId('explain-headline');
    expect(headline.textContent).not.toContain('\u202E');
    expect(within(headline).getByLabelText(/hidden character U\+202E/)).toHaveProperty(
      'textContent',
      '[U+202E]'
    );
  });

  it('warns about the hidden character above the details', () => {
    render(<ExplainResult view={createExplainView(INVOICE)} />);

    expect(screen.getByTestId('explain-warning').textContent).toContain(
      'The description contains 1 hidden character'
    );
  });

  it('marks the user’s output and flags the look-alike', () => {
    render(
      <ExplainResult
        view={createExplainView(TRANSACTION, [{ address: OWNED, label: 'Cold storage' }])}
      />
    );

    expect(screen.getByText('Yours: Cold storage')).toBeTruthy();
    expect(screen.getByText('Look-alike of Cold storage')).toBeTruthy();
    expect(screen.getByTestId('explain-warning').textContent).toContain(
      'Output 1 imitates your address'
    );
    expect(screen.getAllByText('zzzzzzzzzzzzzzzzzzzzzzzz').length).toBeGreaterThan(0);
  });

  it('shows a hidden character in the user’s own label as a marker in the warning', () => {
    render(
      <ExplainResult
        view={createExplainView(TRANSACTION, [{ address: OWNED, label: 'Cold\u202Estorage' }])}
      />
    );

    const warning = screen.getByTestId('explain-warning');
    expect(warning.textContent).not.toContain('\u202E');
    expect(within(warning).getAllByLabelText(/hidden character U\+202E/).length).toBeGreaterThan(0);
  });

  it('shows (empty) for an invoice with an empty description', () => {
    const empty = { ...INVOICE, invoice: { ...INVOICE.invoice, description: '' } };
    render(<ExplainResult view={createExplainView(empty)} />);

    expect(screen.getByText('(empty)')).toBeTruthy();
  });

  it('keeps the raw JSON behind a disclosure', () => {
    render(<ExplainResult view={createExplainView(TRANSACTION)} />);

    const summary = screen.getByText('Raw JSON');
    expect(summary.closest('details')?.open).toBe(false);
  });
});
