import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, describe as feature, it as scenario, vi } from 'vitest';

import { bdd } from '../lib/bdd';
import { MobileNav } from './mobile-nav';

const { given, when, then } = bdd;

const usePathnameMock = vi.fn();

vi.mock('next/navigation', () => ({
  usePathname: () => usePathnameMock(),
}));

afterEach(() => {
  cleanup();
  usePathnameMock.mockReset();
});

feature('mobile nav', () => {
  scenario('opening the menu exposes every primary route', async () => {
    usePathnameMock.mockReturnValue('/');
    given('the rendered mobile nav trigger', () => render(<MobileNav />));
    when('the menu is opened', () =>
      fireEvent.keyDown(screen.getByLabelText('Open menu'), { key: 'Enter' })
    );
    await then('all page links are shown', async () => {
      await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Holdings' })).toBeTruthy());
      expect(screen.getByRole('menuitem', { name: 'Add Wallet' })).toBeTruthy();
      expect(screen.getByRole('menuitem', { name: 'Markets' })).toBeTruthy();
      expect(screen.getByRole('menuitem', { name: 'Trade' })).toBeTruthy();
      expect(screen.getByRole('menuitem', { name: 'Collectibles' })).toBeTruthy();
      expect(screen.getByRole('menuitem', { name: 'Settings' })).toBeTruthy();
    });
  });

  scenario('marks the current route so a visitor can tell where they are', async () => {
    usePathnameMock.mockReturnValue('/holdings');
    given('the mobile nav is open on the Holdings route', async () => {
      render(<MobileNav />);
      fireEvent.keyDown(screen.getByLabelText('Open menu'), { key: 'Enter' });
      await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Holdings' })).toBeTruthy());
    });
    then('the Holdings item is marked as the current page', () => {
      expect(screen.getByRole('menuitem', { name: 'Holdings' }).getAttribute('aria-current')).toBe(
        'page'
      );
    });
    then('an unrelated item is not marked current', () => {
      expect(
        screen.getByRole('menuitem', { name: 'Markets' }).getAttribute('aria-current')
      ).toBeNull();
    });
  });

  scenario('marks the parent route when on a nested page', async () => {
    usePathnameMock.mockReturnValue('/holdings/add');
    given('the mobile nav is open on a page nested under Holdings', async () => {
      render(<MobileNav />);
      fireEvent.keyDown(screen.getByLabelText('Open menu'), { key: 'Enter' });
      await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Holdings' })).toBeTruthy());
    });
    then('the Holdings item is still marked as the current page', () => {
      expect(screen.getByRole('menuitem', { name: 'Holdings' }).getAttribute('aria-current')).toBe(
        'page'
      );
    });
  });

  scenario('keeps the less frequent destinations reachable under a More label', async () => {
    usePathnameMock.mockReturnValue('/');
    given('the open mobile nav', async () => {
      render(<MobileNav />);
      fireEvent.keyDown(screen.getByLabelText('Open menu'), { key: 'Enter' });
      await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Holdings' })).toBeTruthy());
    });
    then('Stock-to-flow and Account sit under More', () => {
      expect(screen.getByText('More')).toBeTruthy();
      expect(screen.getByRole('menuitem', { name: 'Stock-to-flow' })).toBeTruthy();
      expect(screen.getByRole('menuitem', { name: 'Account' })).toBeTruthy();
    });
  });

  scenario('the add wallet page marks Add Wallet and nothing else', async () => {
    usePathnameMock.mockReturnValue('/wallet/add');
    given('the mobile nav is open on the add wallet page', async () => {
      render(<MobileNav />);
      fireEvent.keyDown(screen.getByLabelText('Open menu'), { key: 'Enter' });
      await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Holdings' })).toBeTruthy());
    });
    then('exactly one item is current and it is Add Wallet', () => {
      const current = screen
        .getAllByRole('menuitem')
        .filter((item) => item.getAttribute('aria-current') === 'page');
      expect(current).toHaveLength(1);
      expect(current[0]?.textContent).toBe('Add Wallet');
    });
  });

  scenario('offers the wallet list and the activity page', async () => {
    usePathnameMock.mockReturnValue('/');
    given('the open mobile nav', async () => {
      render(<MobileNav />);
      fireEvent.keyDown(screen.getByLabelText('Open menu'), { key: 'Enter' });
      await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Wallets' })).toBeTruthy());
    });
    then('Activity is offered beside Wallets', () => {
      expect(screen.getByRole('menuitem', { name: 'Activity' })).toBeTruthy();
    });
    then('Agent is offered and links to the page, not the endpoint', () => {
      expect(screen.getByRole('menuitem', { name: 'Agent' }).getAttribute('href')).toBe('/agent');
    });
  });

  scenario('a wallet detail page marks Wallets and nothing else', async () => {
    usePathnameMock.mockReturnValue('/wallet/btc/bc1qsample');
    given('the mobile nav is open on a wallet detail page', async () => {
      render(<MobileNav />);
      fireEvent.keyDown(screen.getByLabelText('Open menu'), { key: 'Enter' });
      await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Wallets' })).toBeTruthy());
    });
    then('exactly one item is current and it is Wallets', () => {
      const current = screen
        .getAllByRole('menuitem')
        .filter((item) => item.getAttribute('aria-current') === 'page');
      expect(current).toHaveLength(1);
      expect(current[0]?.textContent).toBe('Wallets');
    });
  });

  scenario('a transaction page marks Activity', async () => {
    usePathnameMock.mockReturnValue('/tx/btc/540dc188');
    given('the mobile nav is open on a transaction page', async () => {
      render(<MobileNav />);
      fireEvent.keyDown(screen.getByLabelText('Open menu'), { key: 'Enter' });
      await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Activity' })).toBeTruthy());
    });
    then('Activity is the current page', () => {
      expect(screen.getByRole('menuitem', { name: 'Activity' }).getAttribute('aria-current')).toBe(
        'page'
      );
    });
  });
});
