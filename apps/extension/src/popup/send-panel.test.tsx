// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { SendOutcomeView, SendQuoteView } from '../messages.js';
import { SendPanel, type SendCommands } from './send-panel.js';

afterEach(() => {
  cleanup();
});

const BTC_RECIPIENT = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';

const HEURISTIC_QUOTE: SendQuoteView = {
  quoteId: 'send-1',
  chain: 'btc',
  recipient: BTC_RECIPIENT,
  amountLabel: '0.001 BTC (100000 sats)',
  feeLabel: '0.00000924 BTC (924 sats)',
  details: [
    { label: 'Fee rate', value: '6 sat/vB (medium)' },
    { label: 'Inputs', value: '1 coin' },
    { label: 'Change', value: '0.00099076 BTC (99076 sats)' },
  ],
  totalLabel: '0.00100924 BTC (100924 sats)',
  protectionNotice: 'No Ordinals or Runes indexer is set up.',
  requiresAcknowledgement: true,
};

const ADDRESSES = {
  btc: 'bc1pmzfrwwndsqmk5yh69yjr5lfgfg4ev8c0tsc06e',
  stx: 'SP1',
  eth: '0x1',
  sol: 'So1',
  sui: '0x2',
};

function commands(outcomes: SendOutcomeView[]): SendCommands & {
  confirm: ReturnType<typeof vi.fn>;
  rebroadcast: ReturnType<typeof vi.fn>;
} {
  const next = () => {
    const outcome = outcomes.shift();
    if (outcome === undefined) throw new Error('no outcome left');
    return Promise.resolve(outcome);
  };
  return {
    quote: vi.fn(() => Promise.resolve(HEURISTIC_QUOTE)),
    confirm: vi.fn(next),
    rebroadcast: vi.fn(next),
  };
}

async function reviewBtcSend() {
  fireEvent.change(screen.getByLabelText(/Recipient Address/), {
    target: { value: BTC_RECIPIENT },
  });
  fireEvent.change(screen.getByLabelText(/Amount/), { target: { value: '0.001' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review Transfer' }));
  await screen.findByText('Confirm Transfer');
}

describe('SendPanel', () => {
  it('shows the quoted fee and keeps Confirm off until the size-rule notice is ticked', async () => {
    const cmds = commands([
      { status: 'accepted', chain: 'btc', txid: 'abc', feeLabel: HEURISTIC_QUOTE.feeLabel },
    ]);
    render(<SendPanel fromAddresses={ADDRESSES} balances={{}} commands={cmds} onSent={vi.fn()} />);
    await reviewBtcSend();

    expect(screen.getByText(HEURISTIC_QUOTE.feeLabel)).toBeTruthy();
    expect(screen.getByText('1 coin')).toBeTruthy();
    expect(screen.getByText(HEURISTIC_QUOTE.totalLabel)).toBeTruthy();
    const confirm = screen.getByRole('button', { name: 'Confirm & Send' });
    expect(confirm.hasAttribute('disabled')).toBe(true);

    fireEvent.click(screen.getByRole('checkbox'));
    expect(confirm.hasAttribute('disabled')).toBe(false);
    fireEvent.click(confirm);
    await screen.findByText('BTC transaction sent');
    expect(cmds.confirm).toHaveBeenCalledWith({
      type: 'confirmSend',
      quoteId: 'send-1',
      acknowledgeHeuristic: true,
    });
  });

  it('after an uncertain broadcast, hides Confirm and re-sends the same transaction', async () => {
    const cmds = commands([
      { status: 'uncertain', chain: 'btc', reason: 'no reply within 30s', retryId: 'retry-1' },
      { status: 'accepted', chain: 'btc', txid: 'abc', feeLabel: HEURISTIC_QUOTE.feeLabel },
    ]);
    render(<SendPanel fromAddresses={ADDRESSES} balances={{}} commands={cmds} onSent={vi.fn()} />);
    await reviewBtcSend();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm & Send' }));

    await screen.findByText(/may have been sent/);
    expect(screen.queryByRole('button', { name: 'Confirm & Send' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    await screen.findByText('BTC transaction sent');
    expect(cmds.rebroadcast).toHaveBeenCalledWith({ type: 'rebroadcastSend', retryId: 'retry-1' });
    expect(cmds.confirm).toHaveBeenCalledTimes(1);
  });

  it('says a rejected send was not sent, with the reason', async () => {
    const cmds = commands([{ status: 'rejected', chain: 'btc', reason: 'dust output' }]);
    render(<SendPanel fromAddresses={ADDRESSES} balances={{}} commands={cmds} onSent={vi.fn()} />);
    await reviewBtcSend();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm & Send' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Not sent'));
    expect(screen.getByRole('alert').textContent).toContain('dust output');
  });

  it('after a re-send that stays uncertain, still offers no new send', async () => {
    const cmds = commands([
      { status: 'uncertain', chain: 'btc', reason: 'no reply within 30s', retryId: 'retry-1' },
      {
        status: 'uncertain',
        chain: 'btc',
        reason: 'nonce too low. Check your activity before sending again.',
        retryId: 'retry-1',
      },
    ]);
    render(<SendPanel fromAddresses={ADDRESSES} balances={{}} commands={cmds} onSent={vi.fn()} />);
    await reviewBtcSend();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm & Send' }));
    await screen.findByText(/may have been sent/);
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));

    await screen.findByText(/Check your activity before sending again/);
    expect(screen.queryByText(/Not sent/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Confirm & Send' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit and review again' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Review Transfer' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Check again' })).toBeTruthy();
  });
  it('Max asks the background for a max quote, fills the amount, and explains it', async () => {
    const maxQuote: SendQuoteView = {
      quoteId: 'send-max',
      chain: 'sol',
      recipient: 'So1Recipient',
      amountText: '1.999995',
      amountLabel: '1.999995 SOL',
      feeLabel: '0.000005 SOL',
      details: [],
      totalLabel: '2 SOL',
      protectionNotice: null,
      requiresAcknowledgement: false,
      maxNote: 'Max sends everything except the fee, so this account is left with 0 SOL.',
      notice: 'This empties your Solana account. It reopens when it next receives SOL.',
    };
    const cmds = commands([]);
    cmds.quote = vi.fn(() => Promise.resolve(maxQuote));
    render(<SendPanel fromAddresses={ADDRESSES} balances={{}} commands={cmds} onSent={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'SOL' }));

    const max = screen.getByRole('button', { name: 'Max' });
    expect(max.hasAttribute('disabled')).toBe(true);
    fireEvent.change(screen.getByLabelText(/Recipient Address/), {
      target: { value: '7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV' },
    });
    expect(max.hasAttribute('disabled')).toBe(false);
    fireEvent.click(max);

    await screen.findByText('Confirm Transfer');
    expect(cmds.quote).toHaveBeenCalledWith({
      type: 'quoteSend',
      chain: 'sol',
      recipient: '7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV',
      amountText: '',
      feeTier: undefined,
      memo: undefined,
      max: true,
    });
    expect(screen.getByText(maxQuote.maxNote ?? '')).toBeTruthy();
    expect(screen.getByTestId('send-review-notice').textContent).toBe(maxQuote.notice);
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLInputElement>(/Amount/).value).toBe('1.999995');
    });
  });
});
