/**
 * The theme a visitor with no stored choice gets.
 *
 * This one constant is the rollout switch for Afterlight. It only sets the
 * default: a stored theme is never overwritten, so changing it back restores
 * the earlier first visit without touching anyone's saved choice.
 */
export const FIRST_VISIT_THEME: 'terminal' | 'afterlight' = 'afterlight';

export const AFTERLIGHT_CLASS = 'theme-afterlight';
