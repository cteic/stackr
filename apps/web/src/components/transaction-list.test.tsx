import type { Transaction } from '@stackr/models';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { TransactionList } from './transaction-list';

const TX: Transaction = {
  hash: '0xabc',
  chain: 'eth',
  type: 'receive',
  amount: '1.5',
  counterparty: '0xdef',
  timestamp: '2026-06-11T10:00:00.000Z',
  confirmed: true,
};

afterEach(() => {
  cleanup();
});

describe('TransactionList', () => {
  it('gives each row a focus-visible ring so keyboard users can see where they are', () => {
    render(<TransactionList transactions={[TX]} chain="eth" isLoading={false} />);

    const row = screen.getByRole('link');
    expect(row.className).toContain('focus-visible:ring-2');
    expect(row.className).toContain('focus-visible:ring-ring');
  });

  it('renders demo rows as plain rows marked Demo, never as explorer links', () => {
    render(<TransactionList transactions={[TX]} chain="eth" isLoading={false} demo />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('Demo')).toBeTruthy();
  });

  it('links a demo Bitcoin row to its marked demo detail page', () => {
    const demoTx: Transaction = {
      ...TX,
      chain: 'btc',
      hash: `${'0'.repeat(60)}de01`,
    };
    render(<TransactionList transactions={[demoTx]} chain="btc" isLoading={false} demo />);
    expect(screen.getByRole('link').getAttribute('href')).toBe(`/tx/btc/${'0'.repeat(60)}de01`);
    expect(screen.getByText('Demo')).toBeTruthy();
  });

  it('keeps a demo Bitcoin row with an unknown hash as a plain row', () => {
    const demoTx: Transaction = { ...TX, chain: 'btc', hash: 'f'.repeat(64) };
    render(<TransactionList transactions={[demoTx]} chain="btc" isLoading={false} demo />);
    expect(screen.queryByRole('link')).toBeNull();
  });
});
