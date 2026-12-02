import { afterEach, describe as feature, it as scenario, expect, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { bdd } from '@/lib/bdd';
import { PaymentActivity } from './payment-activity';

afterEach(cleanup);
const { given, when, then } = bdd;

feature('agent payment activity', () => {
  scenario('shows paid-but-failed spend and clears the local example', () => {
    given('the payment activity page', () => render(<PaymentActivity />));
    when('example records are loaded', () =>
      fireEvent.click(screen.getByRole('button', { name: 'Load example records' })),
    );
    then('payment and delivery are reported separately', () => {
      expect(screen.getByText('151 sats')).toBeTruthy();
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
