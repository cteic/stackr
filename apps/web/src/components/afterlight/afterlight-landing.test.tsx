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

const push = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
}));

const store = getDefaultStore();

function launchLink(): HTMLElement {
  return screen.getByRole('link', { name: /Launch demo/ });
}

function launchSection(): HTMLElement {
  return screen.getByRole('region', { name: 'Get started' });
}

function stage(): HTMLElement {
  return screen.getByRole('img', { name: /A courier with long locs/ });
}

/**
 * Reports an animation ending on `element`. The test DOM has no
 * AnimationEvent, so React listens for the prefixed event name there.
 */
function endAnimation(element: HTMLElement): void {
  const name = typeof AnimationEvent === 'undefined' ? 'webkitAnimationEnd' : 'animationend';
  act(() => {
    element.dispatchEvent(new Event(name, { bubbles: true }));
  });
}

/** Clicks the link and reports whether the link's own navigation was left alone. */
function clickLaunch(init: MouseEventInit = {}): boolean {
  return fireEvent.click(launchLink(), { button: 0, detail: 1, ...init });
}

function scene(): HTMLElement {
  const element = document.querySelector<HTMLElement>('[data-afterlight-motion]');
  if (!element) throw new Error('the landing did not render its motion wrapper');
  return element;
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  push.mockClear();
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

feature('Afterlight landing: launch transition', () => {
  scenario('a plain click plays the transition, then routes when it ends', () => {
    given('the landing with motion on', () => render(<AfterlightLanding />));
    when('Launch demo is clicked', () => {
      expect(clickLaunch()).toBe(false);
    });
    then('the scene is marked as launching and the route has not changed yet', () => {
      expect(launchSection().hasAttribute('data-afterlight-launch')).toBe(true);
      expect(push).not.toHaveBeenCalled();
    });
    when('another animation in the scene ends', () => endAnimation(launchLink()));
    then('the route still waits', () => expect(push).not.toHaveBeenCalled());
    when('the stage animation ends', () => endAnimation(stage()));
    then('the app routes to the demo once', () => {
      expect(push).toHaveBeenCalledTimes(1);
      expect(push).toHaveBeenCalledWith('/demo');
    });
  });

  scenario('the route changes even if the animation never reports its end', () => {
    given('the landing with motion on and a controlled clock', () => {
      vi.useFakeTimers();
      render(<AfterlightLanding />);
    });
    when('Launch demo is clicked twice and no animation event arrives', () => {
      clickLaunch();
      clickLaunch();
      act(() => vi.advanceTimersByTime(599));
    });
    then('nothing has routed just before the limit', () => expect(push).not.toHaveBeenCalled());
    when('the limit of 600ms passes', () => act(() => vi.advanceTimersByTime(1)));
    then('the app routes to the demo once', () => {
      expect(push).toHaveBeenCalledTimes(1);
      expect(push).toHaveBeenCalledWith('/demo');
    });
    when('a late animation end arrives', () => endAnimation(stage()));
    then('it does not route a second time', () => expect(push).toHaveBeenCalledTimes(1));
  });

  scenario('with motion paused the click is a plain link navigation', () => {
    given('the landing with motion paused', () => {
      render(<AfterlightLanding />);
      fireEvent.click(screen.getByRole('button', { name: 'Pause motion' }));
    });
    then('the click is not intercepted and no transition starts', () => {
      expect(clickLaunch()).toBe(true);
      expect(launchSection().hasAttribute('data-afterlight-launch')).toBe(false);
      expect(push).not.toHaveBeenCalled();
    });
  });

  scenario('with the stored Reduced setting the click is a plain link navigation', () => {
    given('the landing with motion reduced', () => {
      act(() => store.set(motionAtom, 'reduced'));
      render(<AfterlightLanding />);
    });
    then('the click is not intercepted and no transition starts', () => {
      expect(clickLaunch()).toBe(true);
      expect(launchSection().hasAttribute('data-afterlight-launch')).toBe(false);
      expect(push).not.toHaveBeenCalled();
    });
  });

  scenario('when the system asks for reduced motion the click is a plain link navigation', () => {
    given('a system that prefers reduced motion', () => {
      vi.stubGlobal('matchMedia', (query: string) => ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }));
      render(<AfterlightLanding />);
    });
    then('the click is not intercepted and no transition starts', () => {
      expect(clickLaunch()).toBe(true);
      expect(launchSection().hasAttribute('data-afterlight-launch')).toBe(false);
    });
    then('the stub is removed', () => vi.unstubAllGlobals());
  });

  scenario('keyboard, middle and modifier activations stay with the link', () => {
    given('the landing with motion on', () => render(<AfterlightLanding />));
    then('none of them is intercepted', () => {
      expect(clickLaunch({ detail: 0 })).toBe(true);
      fireEvent.keyDown(launchLink(), { key: 'Enter' });
      expect(clickLaunch()).toBe(true);
      expect(clickLaunch({ button: 1 })).toBe(true);
      expect(clickLaunch({ metaKey: true })).toBe(true);
      expect(clickLaunch({ ctrlKey: true })).toBe(true);
      expect(clickLaunch({ shiftKey: true })).toBe(true);
      expect(launchSection().hasAttribute('data-afterlight-launch')).toBe(false);
      expect(push).not.toHaveBeenCalled();
    });
  });
});
