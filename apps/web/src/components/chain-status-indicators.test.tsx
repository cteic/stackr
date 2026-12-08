import { TooltipProvider } from '@stackr/ui';
import { cleanup, render, screen } from '@testing-library/react';
import { getDefaultStore } from 'jotai';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, describe as feature, it as scenario } from 'vitest';

import { bdd } from '../lib/bdd';
import {
  connectedAddressesAtom,
  setConnectedAddressesAtom,
  walletsAtom,
} from '../lib/wallet-store';
import { ChainStatusIndicators } from './chain-status-indicators';

const store = getDefaultStore();

const { given, when, then } = bdd;

function renderWithProviders(ui: ReactNode) {
  return render(<TooltipProvider>{ui}</TooltipProvider>);
}

beforeEach(() => {
  store.set(walletsAtom, []);
  store.set(connectedAddressesAtom, {});
});
afterEach(cleanup);

feature('chain status indicators', () => {
  scenario('renders a dot for every supported chain', () => {
    when('the header status row renders', () => renderWithProviders(<ChainStatusIndicators />));
    then('each chain coin shows its own token logo', () => {
      const logos = ['ETH', 'SOL', 'STX', 'BTC', 'SUI'].map((ticker) =>
        screen.getByLabelText(`${ticker} icon`).querySelector('img')?.getAttribute('src')
      );
      expect(logos).toEqual([
        '/tokens/eth.svg',
        '/tokens/sol.svg',
        '/tokens/stx.svg',
        '/tokens/btc.svg',
        '/tokens/sui.svg',
      ]);
    });
  });

  scenario('a connected chain is lit and others are dimmed', () => {
    given('a connected Ethereum address', () =>
      store.set(setConnectedAddressesAtom, 'eth', ['0xabc'])
    );
    when('the status row renders', () => renderWithProviders(<ChainStatusIndicators />));
    then('the Ethereum dot is at full opacity', () => {
      const ethDot = screen.getByLabelText('ETH icon').parentElement;
      expect(ethDot?.className).toContain('opacity-100');
    });
    then('an unconnected chain is dimmed', () => {
      const solDot = screen.getByLabelText('SOL icon').parentElement;
      expect(solDot?.className).toContain('opacity-70');
    });
  });
});
