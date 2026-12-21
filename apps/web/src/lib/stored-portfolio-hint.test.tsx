import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, describe as feature, it as scenario } from 'vitest';

import { bdd } from './bdd';
import {
  markStoredPortfolio,
  STORED_PORTFOLIO_ATTRIBUTE,
  STORED_PORTFOLIO_SCRIPT,
} from './stored-portfolio-hint';
import { useClearStoredPortfolioHint } from './use-clear-stored-portfolio-hint';

const { given, when, then } = bdd;

/** Runs the script exactly as the page receives it: as text, with no module scope. */
function runPageScript(): void {
  new Function(STORED_PORTFOLIO_SCRIPT)();
}

const RUNNERS = [
  { name: 'the marking function', run: markStoredPortfolio },
  { name: 'the script sent with the page', run: runPageScript },
];

function marked(): boolean {
  return document.documentElement.hasAttribute(STORED_PORTFOLIO_ATTRIBUTE);
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute(STORED_PORTFOLIO_ATTRIBUTE);
});

for (const runner of RUNNERS) {
  feature(`Stored portfolio hint: ${runner.name}`, () => {
    scenario('a first visit with empty storage is not marked', () => {
      when('the script runs', runner.run);
      then('the root carries no mark', () => expect(marked()).toBe(false));
    });

    scenario('a stored wallet marks the root', () => {
      given('one saved wallet', () =>
        localStorage.setItem(
          'stackr-wallets',
          JSON.stringify({ state: { wallets: [{ id: 'a' }] }, version: 1 })
        )
      );
      when('the script runs', runner.run);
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
      when('the script runs', runner.run);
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
      when('the script runs', runner.run);
      then('the root carries no mark and nothing is thrown', () => expect(marked()).toBe(false));
    });

    scenario('a saved wallet still marks the root when the holdings entry is damaged', () => {
      given('one saved wallet and a holdings entry that is not JSON', () => {
        localStorage.setItem(
          'stackr-wallets',
          JSON.stringify({ state: { wallets: [{ id: 'a' }] }, version: 1 })
        );
        localStorage.setItem('stackr-holdings', '{not json');
      });
      when('the script runs', runner.run);
      then('the root is marked', () => expect(marked()).toBe(true));
    });

    scenario('a saved holding still marks the root when the wallets entry is damaged', () => {
      given('a wallets entry that is not JSON and one saved holding', () => {
        localStorage.setItem('stackr-wallets', '{not json');
        localStorage.setItem(
          'stackr-holdings',
          JSON.stringify({ state: { holdings: [{ id: 'a' }] }, version: 2 })
        );
      });
      when('the script runs', runner.run);
      then('the root is marked', () => expect(marked()).toBe(true));
    });
  });
}

feature('Stored portfolio hint: clearing', () => {
  scenario('the mark is removed once the caller has mounted and rendered again', async () => {
    given('a marked root', () =>
      document.documentElement.setAttribute(STORED_PORTFOLIO_ATTRIBUTE, '')
    );
    when('a component using the hook mounts', () => {
      renderHook(() => useClearStoredPortfolioHint());
    });
    await then('the mark is gone', async () => {
      await waitFor(() => expect(marked()).toBe(false));
    });
  });
});
