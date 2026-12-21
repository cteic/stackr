import { afterEach, beforeEach, expect, describe as feature, it as scenario, vi } from 'vitest';

import { bdd } from './bdd';
import {
  clearStoredPortfolioHint,
  markStoredPortfolio,
  STORED_PORTFOLIO_ATTRIBUTE,
  STORED_PORTFOLIO_SCRIPT,
} from './stored-portfolio-hint';

const { given, when, then } = bdd;

const runScript = markStoredPortfolio;

function marked(): boolean {
  return document.documentElement.hasAttribute(STORED_PORTFOLIO_ATTRIBUTE);
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute(STORED_PORTFOLIO_ATTRIBUTE);
});
afterEach(() => vi.useRealTimers());

feature('Stored portfolio hint: the first-paint script', () => {
  scenario('a first visit with empty storage is not marked', () => {
    when('the script runs', runScript);
    then('the root carries no mark', () => expect(marked()).toBe(false));
  });

  scenario('a stored wallet marks the root', () => {
    given('one saved wallet', () =>
      localStorage.setItem(
        'stackr-wallets',
        JSON.stringify({ state: { wallets: [{ id: 'a' }] }, version: 1 })
      )
    );
    when('the script runs', runScript);
    then('the root is marked', () => expect(marked()).toBe(true));
  });

  scenario('a stored holding marks the root', () => {
    given('one saved holding and an empty wallet list', () => {
      localStorage.setItem(
        'stackr-wallets',
        JSON.stringify({ state: { wallets: [] }, version: 1 })
      );
      localStorage.setItem(
        'stackr-holdings',
        JSON.stringify({ state: { holdings: [{ id: 'a' }] }, version: 2 })
      );
    });
    when('the script runs', runScript);
    then('the root is marked', () => expect(marked()).toBe(true));
  });

  scenario('empty lists and unreadable storage are treated as a first visit', () => {
    given('an empty wallet list and a holdings entry that is not JSON', () => {
      localStorage.setItem(
        'stackr-wallets',
        JSON.stringify({ state: { wallets: [] }, version: 1 })
      );
      localStorage.setItem('stackr-holdings', '{not json');
    });
    when('the script runs', runScript);
    then('the root carries no mark and nothing is thrown', () => expect(marked()).toBe(false));
  });
});

feature('Stored portfolio hint: the script sent with the page', () => {
  scenario('it is the marking function, called once, and names the shared attribute', () => {
    then('the script wraps the function and uses the attribute the stylesheet reads', () => {
      expect(STORED_PORTFOLIO_SCRIPT.startsWith('(function markStoredPortfolio(')).toBe(true);
      expect(STORED_PORTFOLIO_SCRIPT.endsWith('})()')).toBe(true);
      expect(STORED_PORTFOLIO_SCRIPT).toContain(STORED_PORTFOLIO_ATTRIBUTE);
    });
  });
});

feature('Stored portfolio hint: clearing', () => {
  scenario('the mark is removed two frames after mount', () => {
    given('a marked root and a controlled clock', () => {
      vi.useFakeTimers();
      document.documentElement.setAttribute(STORED_PORTFOLIO_ATTRIBUTE, '');
    });
    when('the dashboard mounts', () => {
      clearStoredPortfolioHint();
    });
    then('the mark is still there on the first frame', () => {
      vi.advanceTimersToNextFrame();
      expect(marked()).toBe(true);
    });
    then('it is gone on the second', () => {
      vi.advanceTimersToNextFrame();
      expect(marked()).toBe(false);
    });
  });

  scenario('unmounting first cancels the removal', () => {
    given('a marked root and a controlled clock', () => {
      vi.useFakeTimers();
      document.documentElement.setAttribute(STORED_PORTFOLIO_ATTRIBUTE, '');
    });
    when('the dashboard mounts and unmounts at once', () => {
      clearStoredPortfolioHint()();
      vi.advanceTimersToNextFrame();
      vi.advanceTimersToNextFrame();
    });
    then('the mark is left for the next mount to clear', () => expect(marked()).toBe(true));
  });
});
