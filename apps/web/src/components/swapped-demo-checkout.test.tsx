import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, describe as feature, it as scenario, vi } from 'vitest';

import { bdd } from '../lib/bdd';
import { SwappedDemoCheckout } from './swapped-demo-checkout';

const { given, when, then, and } = bdd;

const STEP_MS = 100;

function renderCheckout() {
  render(
    <SwappedDemoCheckout
      assetLabel="BTC"
      walletLabel="Cold storage"
      address="bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh"
      stepMs={STEP_MS}
    />
  );
}

const currentStep = () => document.querySelector('[aria-current="step"]')?.textContent;
const nextStep = () => act(() => vi.advanceTimersByTime(STEP_MS));

beforeEach(() => vi.useFakeTimers());

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

feature('Swapped demo checkout', () => {
  scenario('it says no money moves and shows what is being bought', () => {
    given('the demo checkout', renderCheckout);
    then('the notice, the asset and the full address are shown', () => {
      expect(screen.getByText(/No payment is taken and no crypto is sent/)).toBeTruthy();
      expect(screen.getByText('BTC')).toBeTruthy();
      expect(screen.getByText('bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh')).toBeTruthy();
    });
  });

  scenario('a simulated payment walks the three buy states in order', () => {
    given('the demo checkout', renderCheckout);
    when('a payment is simulated', () =>
      fireEvent.click(screen.getByRole('button', { name: 'Simulate a payment' }))
    );
    then('the order starts at payment_pending', () =>
      expect(currentStep()).toBe('payment_pending')
    );
    when('the payment clears', nextStep);
    then('the order is broadcast', () => expect(currentStep()).toBe('order_broadcasted'));
    when('the transfer confirms', nextStep);
    then('the order is completed and stays there', () => {
      expect(currentStep()).toBe('order_completed');
      nextStep();
      expect(currentStep()).toBe('order_completed');
    });
  });

  scenario('a declined payment ends cancelled and offers another try', () => {
    given('the demo checkout', renderCheckout);
    when('a declined payment is simulated', () =>
      fireEvent.click(screen.getByRole('button', { name: 'Simulate a declined payment' }))
    );
    then('the order starts at payment_pending', () =>
      expect(currentStep()).toBe('payment_pending')
    );
    when('the payment is refused', nextStep);
    then('the order is cancelled and nothing was charged', () => {
      expect(currentStep()).toBe('order_cancelled');
      expect(screen.getByRole('status').textContent).toContain('Nothing was charged');
    });
    when('the payment is tried again', () =>
      fireEvent.click(screen.getByRole('button', { name: 'Try the payment again' }))
    );
    and('it clears this time', () => {
      nextStep();
      nextStep();
    });
    then('the order completes', () => expect(currentStep()).toBe('order_completed'));
  });
});
