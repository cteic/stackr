/** How long the launch animation runs, in milliseconds. */
export const LAUNCH_ANIMATION_MS = 450;

/**
 * The longest the route change may wait. The timer fires whether or not the
 * animation reports its end, so a missed event never strands the visitor.
 */
export const LAUNCH_FALLBACK_MS = 600;

/** The class of the element whose animation ending completes the launch. */
export const LAUNCH_STAGE_CLASS = 'afterlight-stage';

export interface LaunchMotion {
  /** The landing's pause control is on. */
  paused: boolean;
  /** The stored Motion setting is Reduced. */
  reduced: boolean;
  /** The system asks for reduced motion. */
  prefersReducedMotion: boolean;
}

/** The parts of a click that decide whether it is a plain primary activation. */
export interface LaunchClick {
  button: number;
  /** Click count. Most engines report 0 for a link activated from the keyboard. */
  detail: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  defaultPrevented: boolean;
}

/**
 * Whether a click on "Launch demo" should play the transition before routing.
 * Anything else is left to the link: no motion wanted, a keyboard activation,
 * a middle click, or a modifier that opens the link somewhere else.
 */
export function shouldPlayLaunchTransition(
  motion: LaunchMotion,
  click: LaunchClick,
  fromKeyboard = false
): boolean {
  if (motion.paused || motion.reduced || motion.prefersReducedMotion) return false;
  // One engine reports a click count of 1 for Enter on a link, so the caller
  // also says whether a key press on the link led to this click.
  if (fromKeyboard) return false;
  if (click.defaultPrevented) return false;
  if (click.button !== 0 || click.detail === 0) return false;
  return !(click.metaKey || click.ctrlKey || click.shiftKey || click.altKey);
}

/** Reads the system preference. False where the query is not supported. */
export function systemPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
