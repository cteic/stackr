import { atom } from 'jotai';

import { motionAtom } from './settings-store';

/**
 * Whether the visitor pressed the landing's pause control. It is held in
 * memory only: a reload starts motion again. The lasting choice is the
 * Motion setting.
 */
export const motionPausedAtom = atom(false);

/** True when the stored setting asks for stills, whatever the system reports. */
export const motionReducedAtom = atom((get) => get(motionAtom) === 'reduced');
