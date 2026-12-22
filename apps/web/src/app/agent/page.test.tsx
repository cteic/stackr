import { btcUnitAtom, hideBalanceAtom } from '@/lib/settings-store';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { getDefaultStore } from 'jotai';
import { afterEach, beforeEach, expect, describe as feature, it as scenario, vi } from 'vitest';

import { bdd } from '../../lib/bdd';
import AgentPage from './page';

const { given, when, then } = bdd;

vi.mock('@/components/header', () => ({ Header: () => null }));

const store = getDefaultStore();
const fetchSpy = vi.fn();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchSpy);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  fetchSpy.mockReset();
  store.set(hideBalanceAtom, false);
  store.set(btcUnitAtom, 'btc');
});

const answer = () => screen.getByTestId('agent-answer').textContent ?? '';
const source = () => screen.getByTestId('agent-source').textContent ?? '';

feature('agent page', () => {
  scenario('it describes the real read tool and its limits', () => {
    given('the Agent page', () => render(<AgentPage />));
    then('the tool and its three arguments are named', () => {
      expect(screen.getAllByText('get_wallet_summary').length).toBeGreaterThan(0);
      expect(screen.getByText(/^chain/).textContent).toContain('(required)');
      expect(screen.getByText(/^address/).textContent).toContain('(required)');
      expect(screen.getByText(/^currency/).textContent).toContain('(optional)');
    });
    then('it says one public address per call and no whole-account view', () =>
      expect(screen.getByText(/one public address per call/).textContent).toContain(
        'no view of a whole account'
      )
    );
    then('it says the tool cannot sign, pay or trade', () => {
      expect(screen.getByText(/cannot sign a message or a transaction/)).toBeTruthy();
      expect(screen.getByText(/cannot send, pay, swap or place an order/)).toBeTruthy();
    });
  });

  scenario('no copy promises an agent that acts', () => {
    given('the Agent page', () => render(<AgentPage />));
    then('nothing says the agent can or will sign, pay, trade or manage an account', () => {
      const text = document.body.textContent ?? '';
      expect(text).not.toMatch(
        /\b(can|will|lets? (it|your agent)) (sign|pay|trade|send|swap|buy|sell|move)\b/i
      );
      expect(text).not.toMatch(/reads? your (whole|entire) (account|portfolio)/i);
    });
  });

  scenario('each sample question is answered from the sample ledger with its source', () => {
    given('the Agent page', () => render(<AgentPage />));
    then('the answers are labelled as samples', () => {
      expect(screen.getByText('Sample answers · not your data')).toBeTruthy();
      expect(screen.getByText('Sample answer')).toBeTruthy();
    });
    then('holdings cites sample wallet reads, one per chain', () => {
      expect(answer()).toContain('1.42525 BTC');
      expect(answer()).toContain('€136,220');
      expect(source()).toBe('Source: Sample wallet reads');
      const evidence = screen.getByTestId('agent-evidence').textContent ?? '';
      expect(evidence.match(/get_wallet_summary/g)).toHaveLength(2);
      expect(evidence).toContain('<sample BTC address>');
    });
    when('the deposit question is chosen', () =>
      fireEvent.click(screen.getByRole('button', { name: 'What just came in?' }))
    );
    then('it cites the sample activity list and calls it a deposit, not a gain', () => {
      expect(answer()).toContain('not a market gain');
      expect(source()).toBe('Source: Sample activity list');
      expect(
        screen.getByRole('button', { name: 'What just came in?' }).getAttribute('aria-pressed')
      ).toBe('true');
    });
    when('the spread question is chosen', () =>
      fireEvent.click(screen.getByRole('button', { name: "What's the spread?" }))
    );
    then('it cites the sample order book', () => {
      expect(answer()).toContain('The spread is €10');
      expect(source()).toBe('Source: Sample order book');
    });
  });

  scenario('the sample request shape is one call for one address', () => {
    given('the Agent page', () => render(<AgentPage />));
    then('the shape is shown as text and marked as not sent', () => {
      const shape = screen.getByTestId('agent-request-shape').textContent ?? '';
      expect(shape).toContain('"method": "tools/call"');
      expect(shape).toContain('"name": "get_wallet_summary"');
      expect(shape).toContain('<one public BTC address>');
      expect(screen.getByText(/This page does not send it/)).toBeTruthy();
    });
  });

  scenario('nothing is fetched on load or when a question is pressed', () => {
    given('the Agent page', () => render(<AgentPage />));
    when('every question is pressed', () => {
      for (const name of ["What's in my stack?", 'What just came in?', "What's the spread?"]) {
        fireEvent.click(screen.getByRole('button', { name }));
      }
    });
    then('fetch was never called', () => expect(fetchSpy).not.toHaveBeenCalled());
  });

  scenario('hidden balances remove sample amounts from the answer and its evidence', () => {
    given('the Agent page with balances hidden', () => {
      store.set(hideBalanceAtom, true);
      render(<AgentPage />);
    });
    then('the holdings answer shows no amount', () => {
      expect(answer()).toBe('Balances are hidden. Show them to read this answer.');
      expect(screen.getByTestId('agent-evidence').textContent).toBe('Hidden');
      expect(document.body.textContent).not.toMatch(/1\.425|136,2/);
    });
  });

  scenario('the Bitcoin unit setting applies to the sample Bitcoin amount only', () => {
    given('the Agent page in sats', () => {
      store.set(btcUnitAtom, 'sats');
      render(<AgentPage />);
    });
    then('Bitcoin reads in sats and Stacks stays in STX', () => {
      expect(answer()).toContain('142,525,000 sats');
      expect(answer()).toContain('18,500 STX');
    });
  });
});
