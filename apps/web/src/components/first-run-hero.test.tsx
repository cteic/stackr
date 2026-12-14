import { addWalletAtom, removeWalletAtom, walletsAtom } from '@/lib/wallet-store';
import { validateAddress } from '@stackr/models';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { getDefaultStore } from 'jotai';
import { afterEach, describe, expect, it } from 'vitest';

import { DemoNotice } from './demo-notice';
import { DEMO_WALLETS, FirstRunHero } from './first-run-hero';

const store = getDefaultStore();

/**
 * The hero's one job is getting a first-time visitor from an empty dashboard
 * to a populated one, so the tests pin the three ways in: the two navigation
 * CTAs and the demo-portfolio action (which must add valid watch-only wallets
 * exactly once, however often it's clicked).
 */
describe('FirstRunHero', () => {
  afterEach(() => {
    cleanup();
    const wallets = store.get(walletsAtom);
    const removeWallet = (id: string) => store.set(removeWalletAtom, id);
    wallets.forEach((w) => removeWallet(w.id));
  });

  it('links the primary CTAs to the add-wallet and add-holding flows', () => {
    render(<FirstRunHero />);

    expect(screen.getByRole('link', { name: 'Add a wallet' }).getAttribute('href')).toBe(
      '/wallet/add'
    );
    expect(screen.getByRole('link', { name: 'Add a holding' }).getAttribute('href')).toBe(
      '/holdings/add'
    );
  });

  it('shows a coin logo beside each supported chain', () => {
    render(<FirstRunHero />);

    const list = screen.getByRole('list', { name: 'Supported chains' });
    const coins = Array.from(list.querySelectorAll('img.chain-coin-face'));
    expect(coins.map((img) => img.getAttribute('src'))).toEqual(
      expect.arrayContaining(['/tokens/btc.svg', '/tokens/eth.svg', '/tokens/stx.svg'])
    );
    expect(coins).toHaveLength(5);
  });

  it('loads the demo portfolio as clearly-labelled watch-only wallets', () => {
    render(<FirstRunHero />);

    fireEvent.click(screen.getByRole('button', { name: 'Load demo portfolio' }));

    const wallets = store.get(walletsAtom);
    expect(wallets).toHaveLength(DEMO_WALLETS.length);
    wallets.forEach((w) => expect(w.label).toMatch(/^Demo · /));
  });

  it('does not duplicate demo wallets on a second click', () => {
    render(<FirstRunHero />);

    const button = screen.getByRole('button', { name: 'Load demo portfolio' });
    fireEvent.click(button);
    fireEvent.click(button);

    expect(store.get(walletsAtom)).toHaveLength(DEMO_WALLETS.length);
  });

  it('ships demo addresses that pass the same validation as user input', () => {
    DEMO_WALLETS.forEach((w) => {
      expect(validateAddress(w.chain, w.address).valid).toBe(true);
    });
  });
});

it('removes just the demo wallets and leaves a personal address intact', () => {
  render(
    <>
      <FirstRunHero />
      <DemoNotice />
    </>
  );
  store.set(addWalletAtom, {
    chain: 'btc',
    address: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT',
    label: 'Personal',
  });
  fireEvent.click(screen.getByRole('button', { name: 'Load demo portfolio' }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove demo wallets' }));
  expect(store.get(walletsAtom).map((wallet) => wallet.label)).toEqual(['Personal']);
  cleanup();
  store.set(walletsAtom, []);
});
