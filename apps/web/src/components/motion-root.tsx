'use client';

import { motionPausedAtom, motionReducedAtom } from '@/lib/motion-store';
import { useAtomValue } from 'jotai';
import { useEffect } from 'react';

/**
 * Mirrors the two motion choices onto the document root, where globals.css
 * reads them: `data-motion="reduced"` for the stored setting and
 * `data-motion-paused` for the landing's pause control. Renders nothing.
 */
export function MotionRoot() {
  const reduced = useAtomValue(motionReducedAtom);
  const paused = useAtomValue(motionPausedAtom);

  useEffect(() => {
    const root = document.documentElement;
    if (reduced) root.setAttribute('data-motion', 'reduced');
    else root.removeAttribute('data-motion');
  }, [reduced]);

  useEffect(() => {
    const root = document.documentElement;
    if (paused) root.setAttribute('data-motion-paused', '');
    else root.removeAttribute('data-motion-paused');
  }, [paused]);

  return null;
}
