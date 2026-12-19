import { walletsAtom } from '@/lib/wallet-store';
import type { BtcTransaction } from '@stackr/models';
import type * as QueriesModule from '@stackr/queries';
import { cleanup, render, screen, within } from '@testing-library/react';
import { getDefaultStore } from 'jotai';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BtcTxDetail } from './btc-tx-detail';

const TXID = '540dc188aade3a05e385d73ba750177cd61783df09f24fd962957c2633c040ed';
const SENDER = 'bc1qgstp56wymznm97rq3wunts029m34fgaf29rm4f';
const ME = 'bc1q86pk0d43vatt8hzcrj265spxk4khxutrzyg72x';

const CONFIRMED: BtcTransaction = {
  txid: TXID,
  version: 2,
  locktime: 0,
  size: 223,
  weight: 562,
  vsize: 141,
  fee: 300,
  feeRate: 300 / 141,
  inputs: [
    {
      prevTxid: '9bf5ca21f3ce0081286198f4f49bf821c98cbd0748815c753bd0302b11cb79e6',
      prevVout: 1,
      address: SENDER,
      value: 31_105_307,
      scriptType: 'v0_p2wpkh',
      isCoinbase: false,
      sequence: 0xffffffff,
      hasWitness: true,
    },
  ],
  outputs: [
    { index: 0, address: ME, value: 57_300, scriptType: 'v0_p2wpkh' },
    { index: 1, address: SENDER, value: 31_047_707, scriptType: 'v0_p2wpkh' },
  ],
  status: {
    confirmed: true,
    blockHeight: 937_462,
    blockHash: '00000000000000000000489f7e8a727a576767e20bb3b7b67eedf51fcaab5401',
    blockTime: '2026-02-19T22:57:28.000Z',
  },
  flags: { rbf: false, segwit: true, taproot: false },
};

const txResult = vi.fn();

vi.mock('@/components/header', () => ({ Header: () => null }));

vi.mock('@stackr/queries', async () => {
  const actual = await vi.importActual<typeof QueriesModule>('@stackr/queries');
  return {
    ...actual,
    useBtcTransaction: () => txResult(),
    useBtcTipHeight: () => ({ data: 937_471 }),
  };
});

const store = getDefaultStore();

afterEach(() => {
  cleanup();
  txResult.mockReset();
  store.set(walletsAtom, []);
});

function renderWithWallet(txid = TXID) {
  store.set(walletsAtom, [
    {
      id: '6f1c2a9e-3b7d-4e8a-9c21-5d4f8b0a7e13',
      label: 'Watched wallet',
      chain: 'btc',
      address: ME,
      createdAt: '2026-06-11T10:00:00.000Z',
    },
  ]);
  return render(<BtcTxDetail txid={txid} />);
}

describe('BtcTxDetail', () => {
  it('shows block, confirmations, fee and the net effect for a confirmed tx', () => {
    txResult.mockReturnValue({ data: CONFIRMED, isError: false });

    renderWithWallet();

    expect(screen.getByText('Confirmed')).toBeTruthy();
    expect(screen.getByText('937462')).toBeTruthy();
    expect(screen.getByText('10')).toBeTruthy();
    expect(screen.getByText('2.13 sat/vB')).toBeTruthy();
    expect(screen.getByText('141 vB')).toBeTruthy();
    expect(screen.getByText('562 WU')).toBeTruthy();
    expect(screen.getByText('SegWit')).toBeTruthy();
    expect(screen.queryByText('RBF')).toBeNull();
    expect(screen.getByText('+0.00057300 BTC')).toBeTruthy();
  });

  it('highlights only the outputs that pay a watched address', () => {
    txResult.mockReturnValue({ data: CONFIRMED, isError: false });

    renderWithWallet();

    const watched = screen.getByText(ME).closest('li');
    if (!watched) throw new Error('expected a row for the watched address');
    expect(within(watched).getByText('(yours)')).toBeTruthy();
    for (const address of screen.getAllByText(SENDER)) {
      const row = address.closest('li');
      if (!row) throw new Error('expected a row for the other address');
      expect(within(row).queryByText('(yours)')).toBeNull();
    }
  });

  it('does not display a fabricated wallet net effect from an incomplete watched input', () => {
    txResult.mockReturnValue({
      data: { ...CONFIRMED, inputs: [{ ...CONFIRMED.inputs[0], address: ME, value: null }] },
      isError: false,
    });
    renderWithWallet();
    expect(screen.getByText('Net effect on your wallet: unavailable.')).toBeTruthy();
    expect(screen.queryByText('+0.00057300 BTC')).toBeNull();
  });

  it('shows a mempool tx as unconfirmed with its RBF flag and no block fields', () => {
    txResult.mockReturnValue({
      data: {
        ...CONFIRMED,
        status: { confirmed: false },
        flags: { ...CONFIRMED.flags, rbf: true },
      },
      isError: false,
    });

    renderWithWallet();

    expect(screen.getByText('Unconfirmed · in mempool')).toBeTruthy();
    expect(screen.getByText('RBF')).toBeTruthy();
    expect(screen.queryByText('Confirmations')).toBeNull();
  });

  it('keeps mempool.space as a secondary link that opens in a new tab', () => {
    txResult.mockReturnValue({ data: CONFIRMED, isError: false });

    renderWithWallet();

    const link = screen.getByRole('link', { name: 'View on mempool.space' });
    expect(link.getAttribute('href')).toBe(`https://mempool.space/tx/${TXID}`);
    expect(link.getAttribute('target')).toBe('_blank');
  });

  it('rejects a malformed txid without showing the escape hatch', () => {
    txResult.mockReturnValue({ data: undefined, isError: false });

    renderWithWallet('nope');

    expect(screen.getByText('Invalid transaction id.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'View on mempool.space' })).toBeNull();
  });

  it('marks a demo transaction as not on chain', () => {
    txResult.mockReturnValue({ data: undefined, isError: false });

    renderWithWallet(`${'0'.repeat(60)}de01`);

    expect(screen.getByRole('note').textContent).toContain('Demo transaction: not on chain');
    expect(screen.queryByRole('link', { name: 'View on mempool.space' })).toBeNull();
  });

  it('shows no demo notice for a real transaction', () => {
    txResult.mockReturnValue({ data: CONFIRMED, isError: false });

    renderWithWallet();

    expect(screen.queryByText(/Demo transaction/)).toBeNull();
  });
});
