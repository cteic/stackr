import { DEMO_BTC_ADDRESS } from '@/lib/demo-portfolio';
import { walletsAtom } from '@/lib/wallet-store';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { getDefaultStore } from 'jotai';
import { afterEach, expect, it, vi } from 'vitest';

import AddWalletPage from './page';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/components/narrow-page', () => ({
  NarrowPage: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));

const store = getDefaultStore();
afterEach(() => {
  cleanup();
  store.set(walletsAtom, []);
  push.mockClear();
});

it('refuses a demo address so it cannot show fake balances as a real wallet', () => {
  render(<AddWalletPage />);
  fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'Looks real' } });
  fireEvent.change(screen.getByLabelText('Address'), { target: { value: DEMO_BTC_ADDRESS } });
  fireEvent.click(screen.getByRole('button', { name: 'Add Wallet' }));

  expect(
    screen.getByText('This is a demo address. Load the demo from the dashboard instead.')
  ).toBeTruthy();
  expect(store.get(walletsAtom)).toEqual([]);
  expect(push).not.toHaveBeenCalled();
});
