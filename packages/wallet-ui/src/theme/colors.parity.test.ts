import { describe, expect, it } from 'vitest';

import { auditTheme } from '@cteic/tokens';

import { light, lightTheme, terminalDark, terminalTheme, type SemanticColors } from './colors';
import { flatten } from './contrast';

/**
 * The colours as they were written by hand before they came from Foundry
 * roles, with the WCAG AA contrast fixes applied. The app must look the same.
 */
const handWrittenTerminal: SemanticColors = {
  background: '#000000',
  foreground: '#e8e8e8',
  card: '#060606',
  cardForeground: '#e8e8e8',
  popover: '#0a0a0a',
  popoverForeground: '#e8e8e8',
  primary: '#00d68f',
  primaryForeground: '#000000',
  secondary: '#121212',
  secondaryForeground: '#e8e8e8',
  muted: '#0e0e0e',
  mutedForeground: 'rgba(255, 255, 255, 0.47)',
  accent: '#151515',
  accentForeground: '#e8e8e8',
  destructive: '#ff5247',
  destructiveForeground: '#000000',
  success: '#00d68f',
  successForeground: '#000000',
  warning: '#f5a623',
  warningForeground: '#000000',
  border: 'rgba(255, 255, 255, 0.11)',
  input: 'rgba(255, 255, 255, 0.16)',
  ring: '#00d68f',
};

const handWrittenLight: SemanticColors = {
  background: '#ffffff',
  foreground: '#090910',
  card: '#ffffff',
  cardForeground: '#090910',
  popover: '#ffffff',
  popoverForeground: '#090910',
  primary: '#161524',
  primaryForeground: '#fafafa',
  secondary: '#f3f3f7',
  secondaryForeground: '#161524',
  muted: '#f3f3f7',
  mutedForeground: '#72727c',
  accent: '#f3f3f7',
  accentForeground: '#161524',
  destructive: '#e7000b',
  destructiveForeground: '#fafafa',
  success: '#007f21',
  successForeground: '#fafafa',
  warning: '#916800',
  warningForeground: '#fafafa',
  border: '#e5e5e8',
  input: '#e5e5e8',
  ring: '#4996eb',
};

describe('themes built from Foundry roles', () => {
  it('keep every Terminal colour unchanged', () => {
    expect(terminalDark).toEqual(handWrittenTerminal);
  });

  it('keep every Light colour unchanged', () => {
    expect(light).toEqual(handWrittenLight);
  });

  it.each([
    ['Terminal', terminalTheme],
    ['Light', lightTheme],
  ])('%s passes the Foundry contrast audit', (_name, theme) => {
    expect(auditTheme(theme)).toEqual([]);
  });

  it("gives Terminal's opaque roles the colour its translucent values draw on the page", () => {
    expect(terminalTheme.colors.textMuted).toBe(
      flatten(terminalDark.mutedForeground, terminalDark.background)
    );
    expect(terminalTheme.colors.border).toBe(flatten(terminalDark.border, terminalDark.background));
  });
});
