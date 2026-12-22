import { useSyncExternalStore } from 'react';

import { AFTERLIGHT_CLASS, FIRST_VISIT_THEME } from './first-visit';

function subscribe(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  return () => observer.disconnect();
}

function readClass(): boolean {
  return document.documentElement.classList.contains(AFTERLIGHT_CLASS);
}

function serverSnapshot(): boolean {
  return FIRST_VISIT_THEME === 'afterlight';
}

/**
 * Whether the Afterlight palette is on the document root, as a preset or as
 * the base of a Custom theme. The theme script sets the class before React
 * hydrates, so the first client render already agrees with what is painted.
 */
export function useAfterlightActive(): boolean {
  return useSyncExternalStore(subscribe, readClass, serverSnapshot);
}
