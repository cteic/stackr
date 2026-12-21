import {
  btcUnitAtom,
  currencyAtom,
  hideBalanceAtom,
  motionAtom,
  rehydrateSettings,
} from '@/lib/settings-store';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { getDefaultStore } from 'jotai';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, describe as feature, it as scenario, vi } from 'vitest';

import { bdd } from '../../lib/bdd';
import SettingsPage from './page';

const { given, when, then } = bdd;

vi.mock('@/components/narrow-page', () => ({
  NarrowPage: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));

const store = getDefaultStore();

beforeEach(() => {
  localStorage.removeItem('stackr-settings');
  rehydrateSettings(store);
});

afterEach(() => cleanup());

feature('settings page', () => {
  scenario('the existing controls and notice are still there', () => {
    given('the settings page', () => render(<SettingsPage />));
    then('currency and the non-custodial notice are shown', () => {
      expect(screen.getByLabelText('Currency')).toBeTruthy();
      expect(screen.getByText(/non-custodial/i)).toBeTruthy();
    });
  });

  scenario('choosing sats stores the Bitcoin unit and leaves currency alone', () => {
    given('the settings page', () => render(<SettingsPage />));
    when('sats is pressed', () => fireEvent.click(screen.getByRole('button', { name: 'sats' })));
    then('the unit is sats and the button reports pressed', () => {
      expect(store.get(btcUnitAtom)).toBe('sats');
      expect(screen.getByRole('button', { name: 'sats' }).getAttribute('aria-pressed')).toBe(
        'true'
      );
      expect(screen.getByRole('button', { name: 'BTC' }).getAttribute('aria-pressed')).toBe(
        'false'
      );
    });
    then('the currency is unchanged', () => expect(store.get(currencyAtom)).toBe('usd'));
  });

  scenario('choosing reduced motion stores it', () => {
    given('the settings page', () => render(<SettingsPage />));
    when('Reduced is pressed', () =>
      fireEvent.click(screen.getByRole('button', { name: 'Reduced' }))
    );
    then('the motion setting is reduced', () => expect(store.get(motionAtom)).toBe('reduced'));
  });

  scenario('the hide balances switch mirrors the header action', () => {
    given('the settings page with balances shown', () => render(<SettingsPage />));
    then('the switch is off', () =>
      expect(
        screen.getByRole('switch', { name: 'Hide balances' }).getAttribute('aria-checked')
      ).toBe('false')
    );
    when('the switch is pressed', () =>
      fireEvent.click(screen.getByRole('switch', { name: 'Hide balances' }))
    );
    then('balances are hidden in the shared setting', () => {
      expect(store.get(hideBalanceAtom)).toBe(true);
      expect(
        screen.getByRole('switch', { name: 'Hide balances' }).getAttribute('aria-checked')
      ).toBe('true');
    });
    when('it is pressed again', () =>
      fireEvent.click(screen.getByRole('switch', { name: 'Hide balances' }))
    );
    then('balances are shown again', () => expect(store.get(hideBalanceAtom)).toBe(false));
  });
});
