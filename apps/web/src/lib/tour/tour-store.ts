import { atom } from 'jotai';
import { atomWithReducer } from 'jotai/utils';

import { deriveTour, INITIAL_TOUR_STATE, tourReducer } from './tour-model';

/**
 * In-memory tour state, shared by the landing previews and every `/demo`
 * screen. It is deliberately not persisted: a reload or an explicit exit
 * returns the tour to its opening balance, and nothing here touches the
 * wallet list, holdings, query cache or activity controller.
 */
export const tourStateAtom = atomWithReducer(INITIAL_TOUR_STATE, tourReducer);

export const tourViewAtom = atom((get) => deriveTour(get(tourStateAtom)));
