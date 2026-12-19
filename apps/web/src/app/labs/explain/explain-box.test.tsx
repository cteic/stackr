import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BtcHrtError, type ExplainResult, type LoadedDecoder } from '@cteic/btc-hrt';

import { ExplainBoxView } from './explain-box';

const RESULT: ExplainResult = {
  kind: 'transaction',
  headline: 'Moves 1 BTC from 1 input to 0 outputs.',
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
    size_bytes: 60,
    stripped_bytes: 60,
    weight: 240,
    vsize: 60,
    signals_rbf: false,
    inputs: [],
    outputs: [],
    total_out_sats: '0',
  },
};

function loaded(explain: LoadedDecoder['explain']): LoadedDecoder {
  return { goVersion: 'go1.27.4', timing: { compileMs: 1, readyMs: 1, totalMs: 2 }, explain };
}

const NOW = () => 1_765_000_000_000;

afterEach(cleanup);

describe('ExplainBoxView', () => {
  it('says the decoder is unavailable and keeps Explain disabled', () => {
    render(<ExplainBoxView decoder={{ status: 'unavailable' }} owned={[]} now={NOW} />);

    expect(screen.getByTestId('explain-unavailable')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Explain' })).toHaveProperty('disabled', true);
  });

  it('explains on Enter and announces the headline in the live region', () => {
    const explain = vi.fn<LoadedDecoder['explain']>(() => RESULT);
    render(
      <ExplainBoxView
        decoder={{ status: 'ready', decoder: loaded(explain) }}
        owned={[]}
        now={NOW}
      />
    );

    const input = screen.getByLabelText('Lightning invoice or raw transaction hex');
    fireEvent.change(input, { target: { value: '0200' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(explain).toHaveBeenCalledWith('0200', { nowUnix: 1_765_000_000, network: 'mainnet' });
    expect(screen.getByTestId('explain-announcer').textContent).toBe(RESULT.headline);
    expect(screen.getByTestId('explain-result')).toBeTruthy();

    fireEvent.change(input, { target: { value: '0300' } });
    expect(screen.queryByTestId('explain-result')).toBeNull();
  });

  it('adds a line on Shift+Enter instead of explaining', () => {
    render(
      <ExplainBoxView
        decoder={{ status: 'ready', decoder: loaded(() => RESULT) }}
        owned={[]}
        now={NOW}
      />
    );
    const notBlocked = fireEvent.keyDown(
      screen.getByLabelText('Lightning invoice or raw transaction hex'),
      { key: 'Enter', shiftKey: true }
    );

    expect(notBlocked).toBe(true);
    expect(screen.queryByTestId('explain-result')).toBeNull();
  });

  it('announces a second explanation of the same input afresh', () => {
    render(
      <ExplainBoxView
        decoder={{ status: 'ready', decoder: loaded(() => RESULT) }}
        owned={[]}
        now={NOW}
      />
    );
    const input = screen.getByLabelText('Lightning invoice or raw transaction hex');
    const announcer = screen.getByTestId('explain-announcer');
    fireEvent.change(input, { target: { value: '0200' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    const updates = new MutationObserver(() => undefined);
    updates.observe(announcer, { childList: true, subtree: true, characterData: true });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(updates.takeRecords().length).toBeGreaterThan(0);
    expect(announcer.textContent).toBe(RESULT.headline);
  });

  it('shows the error code, its help and the decoder’s own words', () => {
    const decoder = loaded(() => {
      throw new BtcHrtError('invalid_tx', 'unexpected EOF');
    });
    render(<ExplainBoxView decoder={{ status: 'ready', decoder }} owned={[]} now={NOW} />);

    fireEvent.click(screen.getByRole('button', { name: /Unknown amount multiplier/ }));

    const error = screen.getByTestId('explain-error');
    expect(error.textContent).toContain('invalid_tx');
    expect(error.textContent).toContain('unexpected EOF');
    expect(screen.getByTestId('explain-announcer').textContent).toMatch(/^Invalid transaction\./);
    expect(error.getAttribute('role')).toBeNull();
  });

  it('shows why the decoder failed to start', () => {
    render(
      <ExplainBoxView
        decoder={{ status: 'failed', detail: 'digest mismatch' }}
        owned={[]}
        now={NOW}
      />
    );

    expect(screen.getByTestId('explain-failed').textContent).toContain('digest mismatch');
  });
});
