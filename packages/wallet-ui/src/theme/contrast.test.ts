import { describe, expect, it } from 'vitest';

import { light, terminalDark, type SemanticColors } from './colors';
import { contrastRatio, flatten } from './contrast';

/** WCAG AA: body text needs 4.5:1, a focus ring or control edge needs 3:1. */
const TEXT = 4.5;
const UI = 3;

type Pair = readonly [
  foreground: keyof SemanticColors,
  background: keyof SemanticColors,
  min: number,
];

const PAIRS: readonly Pair[] = [
  ['foreground', 'background', TEXT],
  ['foreground', 'card', TEXT],
  ['cardForeground', 'card', TEXT],
  ['popoverForeground', 'popover', TEXT],
  ['mutedForeground', 'background', TEXT],
  ['mutedForeground', 'card', TEXT],
  ['primaryForeground', 'primary', TEXT],
  ['secondaryForeground', 'secondary', TEXT],
  ['accentForeground', 'accent', TEXT],
  ['destructiveForeground', 'destructive', TEXT],
  ['successForeground', 'success', TEXT],
  ['warningForeground', 'warning', TEXT],
  // Status colours double as text on the page.
  ['destructive', 'background', TEXT],
  ['destructive', 'card', TEXT],
  ['success', 'background', TEXT],
  ['success', 'card', TEXT],
  ['warning', 'background', TEXT],
  ['warning', 'card', TEXT],
  ['ring', 'background', UI],
  ['ring', 'card', UI],
];

describe.each([
  ['terminalDark', terminalDark],
  ['light', light],
])('%s contrast', (_name, theme) => {
  it.each(PAIRS)('%s on %s reaches %s:1', (foreground, background, min) => {
    expect(contrastRatio(theme[foreground], theme[background])).toBeGreaterThanOrEqual(min);
  });

  // Design tools hold one opaque value per colour: a translucent colour
  // flattened over the page. That value must still read on the card.
  it('mutedForeground flattened over the page still reads on the card', () => {
    const opaque = flatten(theme.mutedForeground, theme.background);
    expect(contrastRatio(opaque, theme.card)).toBeGreaterThanOrEqual(TEXT);
  });
});

describe('contrastRatio', () => {
  it('matches the WCAG reference values', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 5);
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
  });

  it('flattens a translucent colour over its background', () => {
    expect(flatten('rgba(255, 255, 255, 0.5)', '#000000')).toBe('#808080');
  });
});
