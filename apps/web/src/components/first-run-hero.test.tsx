import {
  addWalletAtom,
  rehydrateWallets,
  removeWalletAtom,
  updateLabelAtom,
  walletsAtom,
} from '@/lib/wallet-store';
import { validateAddress } from '@stackr/models';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { getDefaultStore } from 'jotai';
import { afterEach, describe, expect, it, vi } from 'vitest';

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

  it('keeps an identical manual wallet and removes renamed samples after rehydration in one write', () => {
    const manual = DEMO_WALLETS[0];
    if (!manual) throw new Error('Missing demo fixture');
    const hero = render(<FirstRunHero />);
    fireEvent.click(screen.getByRole('button', { name: 'Load demo portfolio' }));
    hero.unmount();
    const sample = store.get(walletsAtom)[0];
    if (!sample) throw new Error('Missing sample');
    store.set(updateLabelAtom, sample.id, 'Renamed');
    store.set(addWalletAtom, manual);
    const personal = store.get(walletsAtom).at(-1);
    rehydrateWallets();
    render(<DemoNotice />);
    const writes = vi.spyOn(localStorage, 'setItem');
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Remove demo wallets' }));
      expect(writes.mock.calls.filter(([key]) => key === 'stackr-wallets')).toHaveLength(1);
    } finally {
      writes.mockRestore();
    }
    rehydrateWallets();
    expect(store.get(walletsAtom)).toEqual([personal]);
    expect(screen.queryByRole('button', { name: 'Remove demo wallets' })).toBeNull();
  });

  it('does not offer bulk removal for manually entered or legacy sample addresses', () => {
    for (const wallet of DEMO_WALLETS) store.set(addWalletAtom, wallet);
    rehydrateWallets();
    render(<DemoNotice />);
    expect(screen.queryByRole('button', { name: 'Remove demo wallets' })).toBeNull();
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
