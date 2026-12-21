import { expect, describe as feature, it as scenario } from 'vitest';

import { bdd } from './bdd';
import {
  LAUNCH_ANIMATION_MS,
  LAUNCH_FALLBACK_MS,
  shouldPlayLaunchTransition,
  type LaunchClick,
  type LaunchMotion,
} from './launch-transition';

const { given, then } = bdd;

const MOTION_ON: LaunchMotion = { paused: false, reduced: false, prefersReducedMotion: false };
const PRIMARY_CLICK: LaunchClick = {
  button: 0,
  detail: 1,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  defaultPrevented: false,
};

feature('Launch transition: when it plays', () => {
  scenario('a plain primary click with motion on plays the transition', () => {
    then('the transition plays', () =>
      expect(shouldPlayLaunchTransition(MOTION_ON, PRIMARY_CLICK)).toBe(true)
    );
  });

  scenario('any request for less motion skips it', () => {
    given('each way a visitor can ask for stills', () => {
      const cases: LaunchMotion[] = [
        { ...MOTION_ON, paused: true },
        { ...MOTION_ON, reduced: true },
        { ...MOTION_ON, prefersReducedMotion: true },
      ];
      for (const motion of cases) {
        expect(shouldPlayLaunchTransition(motion, PRIMARY_CLICK)).toBe(false);
      }
    });
  });

  scenario('activations the browser should handle are left to the link', () => {
    then('a keyboard activation is not intercepted', () =>
      expect(shouldPlayLaunchTransition(MOTION_ON, { ...PRIMARY_CLICK, detail: 0 })).toBe(false)
    );
    then('nor is one that reports a click count, when a key press led to it', () =>
      expect(shouldPlayLaunchTransition(MOTION_ON, PRIMARY_CLICK, true)).toBe(false)
    );
    then('a middle or secondary button is not intercepted', () => {
      expect(shouldPlayLaunchTransition(MOTION_ON, { ...PRIMARY_CLICK, button: 1 })).toBe(false);
      expect(shouldPlayLaunchTransition(MOTION_ON, { ...PRIMARY_CLICK, button: 2 })).toBe(false);
    });
    then('a modifier click is not intercepted', () => {
      for (const key of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey'] as const) {
        expect(shouldPlayLaunchTransition(MOTION_ON, { ...PRIMARY_CLICK, [key]: true })).toBe(
          false
        );
      }
    });
    then('a click something else already handled is not intercepted', () =>
      expect(
        shouldPlayLaunchTransition(MOTION_ON, { ...PRIMARY_CLICK, defaultPrevented: true })
      ).toBe(false)
    );
  });

  scenario('the wait is bounded', () => {
    then('the fallback is at most 600ms and no shorter than the animation', () => {
      expect(LAUNCH_FALLBACK_MS).toBeLessThanOrEqual(600);
      expect(LAUNCH_ANIMATION_MS).toBeLessThanOrEqual(LAUNCH_FALLBACK_MS);
    });
  });
});
