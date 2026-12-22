import { motionPausedAtom } from '@/lib/motion-store';
import { motionAtom } from '@/lib/settings-store';
import { act, cleanup, render } from '@testing-library/react';
import { getDefaultStore } from 'jotai';
import { afterEach, expect, describe as feature, it as scenario } from 'vitest';

import { bdd } from '../lib/bdd';
import { MotionRoot } from './motion-root';

const { given, when, then } = bdd;

const store = getDefaultStore();
const root = document.documentElement;

afterEach(() => {
  cleanup();
  act(() => {
    store.set(motionAtom, 'system');
    store.set(motionPausedAtom, false);
  });
  root.removeAttribute('data-motion');
  root.removeAttribute('data-motion-paused');
});

feature('motion on the document root', () => {
  scenario('by default the root carries neither mark', () => {
    given('the default settings', () => render(<MotionRoot />));
    then('nothing is set, so every theme animates as before', () => {
      expect(root.hasAttribute('data-motion')).toBe(false);
      expect(root.hasAttribute('data-motion-paused')).toBe(false);
    });
  });

  scenario('the stored reduced setting marks the root and clears again', () => {
    given('the mounted root mirror', () => render(<MotionRoot />));
    when('motion is set to reduced', () => act(() => store.set(motionAtom, 'reduced')));
    then('the root says reduced', () => expect(root.getAttribute('data-motion')).toBe('reduced'));
    when('motion goes back to system', () => act(() => store.set(motionAtom, 'system')));
    then('the mark is removed', () => expect(root.hasAttribute('data-motion')).toBe(false));
  });

  scenario('the pause control marks the root and clears again', () => {
    given('the mounted root mirror', () => render(<MotionRoot />));
    when('motion is paused', () => act(() => store.set(motionPausedAtom, true)));
    then('the root says paused', () => expect(root.hasAttribute('data-motion-paused')).toBe(true));
    when('motion is resumed', () => act(() => store.set(motionPausedAtom, false)));
    then('the mark is removed', () => expect(root.hasAttribute('data-motion-paused')).toBe(false));
  });
});
