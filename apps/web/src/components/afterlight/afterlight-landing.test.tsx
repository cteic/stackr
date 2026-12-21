import { motionPausedAtom } from '@/lib/motion-store';
import { motionAtom } from '@/lib/settings-store';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { getDefaultStore } from 'jotai';
import { afterEach, expect, describe as feature, it as scenario, vi } from 'vitest';

import { bdd } from '../../lib/bdd';
import { AfterlightLanding } from './afterlight-landing';

const { given, when, then } = bdd;

vi.mock('@/components/afterlight/rain-canvas', () => ({
  RainCanvas: () => <canvas data-testid="rain" />,
}));

const store = getDefaultStore();

function scene(): HTMLElement {
  const element = document.querySelector<HTMLElement>('[data-afterlight-motion]');
  if (!element) throw new Error('the landing did not render its motion wrapper');
  return element;
}

afterEach(() => {
  cleanup();
  act(() => {
    store.set(motionAtom, 'system');
    store.set(motionPausedAtom, false);
  });
});

feature('Afterlight landing motion', () => {
  scenario('with motion left to the system the rain runs and can be paused', () => {
    given('the landing with the default motion setting', () => render(<AfterlightLanding />));
    then('the rain is mounted and the scene is running', () => {
      expect(screen.getByTestId('rain')).toBeTruthy();
      expect(scene().getAttribute('data-afterlight-motion')).toBe('running');
    });
    when('Pause motion is pressed', () =>
      fireEvent.click(screen.getByRole('button', { name: 'Pause motion' }))
    );
    then('the rain is gone and the scene is the still', () => {
      expect(screen.queryByTestId('rain')).toBeNull();
      expect(scene().getAttribute('data-afterlight-motion')).toBe('paused');
    });
    then('the pause is shared, so the coin animation can follow it', () =>
      expect(store.get(motionPausedAtom)).toBe(true)
    );
    when('Play motion is pressed', () =>
      fireEvent.click(screen.getByRole('button', { name: 'Play motion' }))
    );
    then('the rain is back', () => {
      expect(screen.getByTestId('rain')).toBeTruthy();
      expect(store.get(motionPausedAtom)).toBe(false);
    });
  });

  scenario('the stored Reduced setting shows the final still with no rain', () => {
    given('motion set to reduced before the landing renders', () => {
      act(() => store.set(motionAtom, 'reduced'));
      render(<AfterlightLanding />);
    });
    then('the rain never mounts and the scene is the still', () => {
      expect(screen.queryByTestId('rain')).toBeNull();
      expect(scene().getAttribute('data-afterlight-motion')).toBe('paused');
    });
    then('the play control gives way to a link to the setting', () => {
      expect(screen.queryByRole('button', { name: /motion/ })).toBeNull();
      expect(
        screen.getByRole('link', { name: 'Motion reduced in Settings' }).getAttribute('href')
      ).toBe('/settings');
    });
    then('the ways in still work as plain links', () => {
      expect(screen.getByRole('link', { name: /Launch demo/ }).getAttribute('href')).toBe('/demo');
      expect(screen.getByRole('link', { name: /Watch a wallet/ }).getAttribute('href')).toBe(
        '/wallet/add'
      );
    });
  });

  scenario('the lens still opens as a finished frame under reduced motion', () => {
    given('the landing with motion reduced', () => {
      act(() => store.set(motionAtom, 'reduced'));
      render(<AfterlightLanding />);
    });
    when('the lens is switched on', () =>
      fireEvent.click(screen.getByRole('button', { name: /Agent lens/ }))
    );
    then('the readout is shown inside the paused scene', () => {
      expect(screen.getByTestId('lens-readout')).toBeTruthy();
      expect(scene().querySelector('[data-afterlight-fx]')).toBeTruthy();
      expect(scene().getAttribute('data-afterlight-motion')).toBe('paused');
    });
  });
});
