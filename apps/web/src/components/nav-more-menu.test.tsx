import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, describe as feature, it as scenario } from 'vitest';

import { bdd } from '../lib/bdd';
import { NavMoreMenu } from './nav-more-menu';

const { given, when, then } = bdd;

afterEach(() => cleanup());

feature('header More menu', () => {
  scenario('opening it shows the less frequent destinations', async () => {
    given('the More trigger', () => render(<NavMoreMenu activeHref={null} />));
    when('it is opened from the keyboard', () =>
      fireEvent.keyDown(screen.getByRole('button', { name: 'More' }), { key: 'Enter' })
    );
    await then('Stock-to-flow, Account and Settings are offered', async () => {
      await waitFor(() =>
        expect(screen.getByRole('menuitem', { name: 'Stock-to-flow' })).toBeTruthy()
      );
      expect(screen.getByRole('menuitem', { name: 'Account' })).toBeTruthy();
      expect(screen.getByRole('menuitem', { name: 'Settings' })).toBeTruthy();
      expect(screen.getByRole('menu', { name: 'More' })).toBeTruthy();
    });
  });

  scenario('the current page inside the menu is marked once', async () => {
    given('the menu on the Settings page', () => render(<NavMoreMenu activeHref="/settings" />));
    then('the closed trigger shows it holds the current page without claiming it', () => {
      const trigger = screen.getByRole('button', { name: 'More' });
      expect(trigger.getAttribute('data-current-inside')).toBe('true');
      expect(trigger.getAttribute('aria-current')).toBeNull();
    });
    when('it is opened', () =>
      fireEvent.keyDown(screen.getByRole('button', { name: 'More' }), { key: 'Enter' })
    );
    await then('only Settings is the current page', async () => {
      await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Settings' })).toBeTruthy());
      const current = screen
        .getAllByRole('menuitem')
        .filter((item) => item.getAttribute('aria-current') === 'page');
      expect(current).toHaveLength(1);
      expect(current[0]?.textContent).toBe('Settings');
    });
  });

  scenario('a page in the bar leaves the trigger unmarked', () => {
    given('the menu on the Holdings page', () => render(<NavMoreMenu activeHref="/holdings" />));
    then('the trigger does not show a current page inside', () =>
      expect(
        screen.getByRole('button', { name: 'More' }).getAttribute('data-current-inside')
      ).toBeNull()
    );
  });
});
