import { afterEach, describe, expect, it } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import {
  GoCallError,
  createSharedResource,
  type GoWasmModule,
  type Guard,
  type WasmManifest,
} from '@/lib/go-wasm';
import { DecoderUnavailableError, type Decoder } from '@/lib/explain/decoder';
import { useExplainDecoder, type DecoderState } from '@/lib/explain/use-explain-decoder';
import { coffeeInvoiceResult, segwitTransactionResult } from '@/lib/explain/test-support/results';
import type { OwnedAddress } from '@stackr/features/explain';
import { ExplainBoxView } from './explain-box';

afterEach(cleanup);

const MANIFEST: WasmManifest = {
  goVersion: 'go1.27.4',
  wasm: { name: 'explain.wasm', bytes: 1, integrity: 'sha384-a' },
  wasmExec: { name: 'wasm_exec.js', bytes: 1, integrity: 'sha384-b' },
};

/** A decoder whose explain answers with `answer(input)`, checked by the caller's guard. */
function decoderAnswering(answer: (input: unknown, options: unknown) => unknown): Decoder {
  const wasmModule: GoWasmModule = {
    goVersion: 'go1.27.4',
    timing: { compileMs: 1, readyMs: 1, totalMs: 2 },
    call<T>(_name: string, args: readonly unknown[], guard: Guard<T>): T {
      const value = answer(args[0], args[1]);
      if (!guard(value)) throw new GoCallError('bad_result', 'rejected by the guard');
      return value;
    },
    close: () => Promise.resolve(),
  };
  return { module: wasmModule, manifest: MANIFEST };
}

const NOW = Date.UTC(2026, 11, 2);

function renderBox(decoder: DecoderState, owned: OwnedAddress[] = []) {
  return render(<ExplainBoxView decoder={decoder} owned={owned} now={() => NOW} />);
}

function paste(value: string) {
  const box = screen.getByLabelText('Lightning invoice or raw transaction hex');
  fireEvent.change(box, { target: { value } });
  fireEvent.keyDown(box, { key: 'Enter' });
}

function explainButton(): HTMLButtonElement {
  const button = screen.getByRole('button', { name: 'Explain' });
  if (!(button instanceof HTMLButtonElement)) throw new Error('not a button');
  return button;
}

describe('ExplainBoxView', () => {
  it('shows a loading state and keeps Explain disabled while the decoder compiles', () => {
    renderBox({ status: 'loading' });
    expect(screen.getByTestId('explain-loading').textContent).toContain('Loading the decoder');
    expect(explainButton().disabled).toBe(true);
  });

  it('renders the unavailable state without throwing when the decoder is absent', () => {
    renderBox({ status: 'unavailable', reason: 'HTTP 404' });
    expect(screen.getByTestId('explain-unavailable').textContent).toContain(
      'The decoder is not available on this site yet.',
    );
    expect(explainButton().disabled).toBe(true);
    // The form still renders and is labelled, so the page reads correctly.
    expect(screen.getByLabelText('Lightning invoice or raw transaction hex')).toBeTruthy();
  });

  it('shows a start-up failure with the loader detail', () => {
    renderBox({ status: 'failed', detail: 'The module does not match its integrity digest' });
    expect(screen.getByTestId('explain-failed').textContent).toContain('integrity digest');
  });

  it('explains an invoice on Enter, passing the caller clock, and announces it', () => {
    const calls: unknown[] = [];
    renderBox({
      status: 'ready',
      decoder: decoderAnswering((input, options) => {
        calls.push([input, options]);
        return coffeeInvoiceResult();
      }),
    });
    paste('lnbc2500u1example');

    expect(calls).toEqual([['lnbc2500u1example', { network: 'mainnet', nowUnix: NOW / 1000 }]]);
    const result = screen.getByTestId('explain-result');
    expect(result.textContent).toContain('Pay 250,000 sats to 03e715...d9ad for "1 cup coffee"');
    expect(result.textContent).toContain('0.0025 BTC');
    expect(screen.getByTestId('explain-announcer').textContent).toContain('Pay 250,000 sats');
  });

  it('explains a transaction in tables and marks the output the user owns', () => {
    renderBox({ status: 'ready', decoder: decoderAnswering(() => segwitTransactionResult()) }, [
      { address: '1Q5YjKVj5yQWHBBsyEBamkfph3cA6G9KK8', label: 'Cold storage' },
    ]);
    paste('0100000000010101');

    expect(screen.getByRole('table', { name: 'Transaction outputs' })).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Transaction inputs' })).toBeTruthy();
    expect(screen.getAllByText('Yours: Cold storage')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Copy address of output 1' })).toBeTruthy();
  });

  it('shows an error by code with the help text and the decoder detail', () => {
    renderBox({
      status: 'ready',
      decoder: decoderAnswering(() => {
        throw new GoCallError('invalid_invoice', 'invalid invoice (mainnet): unknown multiplier x');
      }),
    });
    paste('lnbc2500x1');

    const error = screen.getByTestId('explain-error');
    expect(error.textContent).toContain('Invalid Lightning invoice');
    expect(error.textContent).toContain('invalid_invoice');
    expect(error.textContent).toContain('unknown multiplier x');
    expect(screen.getByTestId('explain-announcer').textContent).toContain(
      'Invalid Lightning invoice',
    );
  });

  it('decodes an example vector in one click', () => {
    const inputs: unknown[] = [];
    renderBox({
      status: 'ready',
      decoder: decoderAnswering(input => {
        inputs.push(input);
        return coffeeInvoiceResult();
      }),
    });
    fireEvent.click(screen.getByRole('button', { name: /1 cup coffee/ }));
    expect(String(inputs[0])).toMatch(/^lnbc2500u1/);
    expect(screen.getByTestId('explain-result')).toBeTruthy();
  });
});

describe('useExplainDecoder', () => {
  it('reports unavailable, not an error, when the manifest is missing', async () => {
    const resource = createSharedResource<Decoder>({
      open: () => Promise.reject(new DecoderUnavailableError('HTTP 404')),
      close: () => Promise.resolve(),
    });
    const { result } = renderHook(() => useExplainDecoder(resource));
    expect(result.current.status).toBe('loading');
    await waitFor(() =>
      expect(result.current).toEqual({ status: 'unavailable', reason: 'HTTP 404' }),
    );
  });

  it('loads once across a double mount and releases on unmount', async () => {
    let opens = 0;
    const resource = createSharedResource<Decoder>({
      open: () => {
        opens += 1;
        return Promise.resolve(decoderAnswering(() => coffeeInvoiceResult()));
      },
      close: () => Promise.resolve(),
    });
    const first = renderHook(() => useExplainDecoder(resource));
    const second = renderHook(() => useExplainDecoder(resource));
    await waitFor(() => expect(second.result.current.status).toBe('ready'));
    expect(first.result.current.status).toBe('ready');
    expect(opens).toBe(1);
    expect(resource.holders()).toBe(2);
    act(() => {
      first.unmount();
      second.unmount();
    });
    expect(resource.holders()).toBe(0);
  });

  it('reports any other start-up error as failed', async () => {
    const resource = createSharedResource<Decoder>({
      open: () => Promise.reject(new Error('Go exited')),
      close: () => Promise.resolve(),
    });
    const { result } = renderHook(() => useExplainDecoder(resource));
    await waitFor(() => expect(result.current).toEqual({ status: 'failed', detail: 'Go exited' }));
  });
});
