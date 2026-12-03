import { afterEach, describe as feature, it as scenario, expect, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act, within } from '@testing-library/react';
import { bdd } from '@/lib/bdd';
import { PaymentActivity } from './payment-activity';
import { exampleRecords } from './example-records';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const { given, when, then } = bdd;

feature('agent payment activity', () => {
  scenario('shows paid-but-failed spend and clears the local example', () => {
    given('the payment activity page', () => render(<PaymentActivity />));
    when('example records are loaded', () =>
      fireEvent.click(screen.getByRole('button', { name: 'Load example records' })),
    );
    then('payment and delivery are reported separately', () => {
      expect(
        within(screen.getByRole('region', { name: 'Payment summary' })).getByText('151 sats'),
      ).toBeTruthy();
      expect(screen.getByText('Paid but failed')).toBeTruthy();
      expect(screen.getByText('failed')).toBeTruthy();
      expect(screen.getByText(/Example records/)).toBeTruthy();
    });
    when('records are cleared', () =>
      fireEvent.click(screen.getByRole('button', { name: 'Clear records' })),
    );
    then('the previous totals disappear', () => expect(screen.queryByText('151 sats')).toBeNull());
  });

  scenario('rejects a secret-bearing export without showing its contents', async () => {
    given('the payment activity page', () => render(<PaymentActivity />));
    const file = new File(['placeholder'], 'records.json', { type: 'application/json' });
    Object.defineProperty(file, 'text', {
      value: vi.fn().mockResolvedValue('[{"preimage":"secret-do-not-display"}]'),
    });
    when('an unsafe export is selected', () =>
      fireEvent.change(screen.getByLabelText('Import payment records'), {
        target: { files: [file] },
      }),
    );
    await then('a safe error replaces the totals', async () => {
      await waitFor(() =>
        expect(screen.getByRole('alert', { name: 'Payment import error' }).textContent).toContain(
          'documented payment fields',
        ),
      );
      expect(screen.queryByText(/secret-do-not-display/)).toBeNull();
    });
  });

  scenario(
    'does not restore a file after the person clears it while it is being read',
    async () => {
      given('the payment activity page', () => render(<PaymentActivity />));
      let complete: ((value: string) => void) | undefined;
      const pending = new Promise<string>(resolve => {
        complete = resolve;
      });
      const file = new File(['placeholder'], 'records.json');
      Object.defineProperty(file, 'text', { value: () => pending });
      when('a file is selected and immediately cleared', () => {
        fireEvent.change(screen.getByLabelText('Import payment records'), {
          target: { files: [file] },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Clear records' }));
        complete?.('[]');
      });
      await then('the cleared state stays empty', async () => {
        await pending;
        await waitFor(() => expect(screen.queryByText(/Imported records ·/)).toBeNull());
        expect(screen.queryByText('Reported spend')).toBeNull();
      });
    },
  );
});

function liveResponse(amount: string): Response {
  const first = exampleRecords[0];
  if (!first) throw new Error('Missing fixture.');
  return Response.json({
    version: 1,
    network: 'regtest',
    observedAt: '2026-12-02T21:00:00.000Z',
    omitted: 0,
    truncated: false,
    records: [
      {
        ...first,
        model: null,
        agentId: null,
        amountMsat: amount,
        feeMsat: '0',
        requestStatus: 'succeeded',
      },
    ],
  });
}

feature('automatic lnget tracking', () => {
  scenario(
    'refreshes real-source snapshots without importing again and stops on clear',
    async () => {
      vi.useFakeTimers();
      let reads = 0;
      const fetcher = vi.fn(async () => {
        reads += 1;
        return liveResponse(reads === 1 ? '100000' : '200000');
      });
      vi.stubGlobal('fetch', fetcher);
      render(<PaymentActivity />);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Connect local lnget' }));
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(screen.getByText('lnget payments · regtest · test funds')).toBeTruthy();
      expect(screen.getByRole('region', { name: 'Payment summary' }).textContent).toContain(
        '100 sats',
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });
      expect(screen.getByRole('region', { name: 'Payment summary' }).textContent).toContain(
        '200 sats',
      );
      expect(screen.getByText(/lnget does not log cached access/)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Clear records' }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(6000);
      });
      expect(fetcher).toHaveBeenCalledTimes(2);
      expect(screen.queryByText('Reported spend')).toBeNull();
    },
  );

  scenario('marks a lost connection while retaining the last known totals', async () => {
    vi.useFakeTimers();
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(liveResponse('100000'))
      .mockRejectedValue(new Error('private upstream detail'));
    vi.stubGlobal('fetch', fetcher);
    render(<PaymentActivity />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Connect local lnget' }));
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(screen.getByRole('alert', { name: 'lnget connection error' }).textContent).toContain(
      'last successful update',
    );
    expect(screen.queryByText(/private upstream detail/)).toBeNull();
    expect(screen.getByText('Reconnecting to local lnget')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Payment summary' }).textContent).toContain(
      '100 sats',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Load example records' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(
      within(screen.getByRole('region', { name: 'Payment summary' })).getByText('151 sats'),
    ).toBeTruthy();
  });

  scenario('ignores a delayed response after disconnecting', async () => {
    let complete: ((response: Response) => void) | undefined;
    const pending = new Promise<Response>(resolve => {
      complete = resolve;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => pending),
    );
    render(<PaymentActivity />);
    fireEvent.click(screen.getByRole('button', { name: 'Connect local lnget' }));
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect lnget' }));
    await act(async () => {
      complete?.(liveResponse('100000'));
      await pending;
    });
    expect(screen.queryByText('Reported spend')).toBeNull();
    expect(screen.queryByText('Watching local lnget payments')).toBeNull();
  });
});

scenario(
  'groups live spend by recorded model and agent while retaining unknown payments',
  async () => {
    const first = exampleRecords[0];
    if (!first) throw new Error('Missing fixture.');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          version: 1,
          network: 'regtest',
          observedAt: '2026-12-03T09:00:00.000Z',
          omitted: 0,
          truncated: false,
          records: [
            { ...first, model: 'ollama/qwen3.5:9b-q8_0', agentId: 'quote-agent', feeMsat: '0' },
            {
              ...first,
              id: 'legacy',
              paymentHash: 'b'.repeat(64),
              model: null,
              agentId: null,
              feeMsat: '0',
              amountMsat: '200000',
            },
          ],
        }),
      ),
    );
    render(<PaymentActivity />);
    fireEvent.click(screen.getByRole('button', { name: 'Connect local lnget' }));
    await waitFor(() =>
      expect(screen.getByRole('region', { name: 'Spend by model' }).textContent).toContain(
        'ollama/qwen3.5:9b-q8_0',
      ),
    );
    const models = screen.getByRole('region', { name: 'Spend by model' });
    expect(models.textContent).toContain('Unknown model');
    expect(models.textContent).toContain('200 sats');
    expect(models.textContent).toContain('100 sats');
    const agents = screen.getByRole('region', { name: 'Spend by agent' });
    expect(agents.textContent).toContain('quote-agent');
    expect(agents.textContent).toContain('Unknown agent');
    expect(screen.getByRole('region', { name: 'Payment summary' }).textContent).toContain(
      '300 sats',
    );
  },
);
