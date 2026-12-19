import type { Chain } from '@stackr/models';

import { createTheme, type Theme } from '@cteic/tokens';

import { flatten } from './contrast';

/**
 * Semantic color sets for the native wallet, mirrored from the web design
 * system (`apps/web/src/app/globals.css`). The web themes are authored as CSS
 * custom properties — `.theme-terminal` (the brand-primary dark look) and the
 * root `@theme` block (light) — which React Native cannot consume, and the
 * light set is authored in `oklch()`, which React Native cannot parse. The
 * values here are the same palette expressed as hex/rgba: terminal copied
 * verbatim, light converted oklch → sRGB. If the web tokens change, this file
 * is the single place the native mapping is updated.
 */
export interface SemanticColors {
  background: string;
  foreground: string;
  card: string;
  cardForeground: string;
  popover: string;
  popoverForeground: string;
  primary: string;
  primaryForeground: string;
  secondary: string;
  secondaryForeground: string;
  muted: string;
  mutedForeground: string;
  accent: string;
  accentForeground: string;
  destructive: string;
  destructiveForeground: string;
  success: string;
  successForeground: string;
  warning: string;
  warningForeground: string;
  border: string;
  input: string;
  ring: string;
}

/**
 * Colours Stackr keeps for itself because no Foundry role fits them: the
 * popover fill, text on a success or warning fill, and Terminal's translucent
 * colours. Foundry roles are opaque hex, but Terminal's muted text, border and
 * input are white at a set alpha so they tint whatever card they sit on.
 */
interface StackrExtras {
  popover: string;
  successForeground: string;
  warningForeground: string;
  translucent?: Pick<SemanticColors, 'mutedForeground' | 'border' | 'input'>;
}

function toSemanticColors({ colors }: Theme, extras: StackrExtras): SemanticColors {
  return {
    background: colors.bg,
    foreground: colors.text,
    card: colors.surface,
    cardForeground: colors.text,
    popover: extras.popover,
    popoverForeground: colors.text,
    primary: colors.primary,
    primaryForeground: colors.onPrimary,
    secondary: colors.secondary,
    secondaryForeground: colors.onSecondary,
    muted: colors.neutralBg,
    mutedForeground: extras.translucent?.mutedForeground ?? colors.textMuted,
    accent: colors.secondaryHover,
    accentForeground: colors.onSecondary,
    destructive: colors.danger,
    destructiveForeground: colors.onDanger,
    success: colors.successText,
    successForeground: extras.successForeground,
    warning: colors.warningText,
    warningForeground: extras.warningForeground,
    border: extras.translucent?.border ?? colors.border,
    input: extras.translucent?.input ?? colors.border,
    ring: colors.focus,
  };
}

const terminalTranslucent = {
  mutedForeground: 'rgba(255, 255, 255, 0.47)',
  border: 'rgba(255, 255, 255, 0.11)',
  input: 'rgba(255, 255, 255, 0.16)',
};

/** Terminal as a Foundry theme. Translucent colours are flattened over black. */
export const terminalTheme: Theme = createTheme({
  name: 'stackr-terminal',
  label: 'Terminal',
  mode: 'dark',
  neutral: 'gray',
  accent: 'green',
  overrides: {
    bg: '#000000',
    surface: '#060606',
    text: '#e8e8e8',
    textMuted: flatten(terminalTranslucent.mutedForeground, '#000000'),
    border: flatten(terminalTranslucent.border, '#000000'),
    focus: '#00d68f',
    primary: '#00d68f',
    onPrimary: '#000000',
    secondary: '#121212',
    secondaryHover: '#151515',
    onSecondary: '#e8e8e8',
    danger: '#ff5247',
    onDanger: '#000000',
    errorText: '#ff5247',
    neutralBg: '#0e0e0e',
    successText: '#00d68f',
    warningText: '#f5a623',
  },
});

/** Light as a Foundry theme. */
export const lightTheme: Theme = createTheme({
  name: 'stackr-light',
  label: 'Light',
  mode: 'light',
  neutral: 'gray',
  accent: 'iris',
  overrides: {
    bg: '#ffffff',
    surface: '#ffffff',
    text: '#090910',
    textMuted: '#72727c',
    border: '#e5e5e8',
    focus: '#4996eb',
    primary: '#161524',
    onPrimary: '#fafafa',
    secondary: '#f3f3f7',
    secondaryHover: '#f3f3f7',
    onSecondary: '#161524',
    danger: '#e7000b',
    onDanger: '#fafafa',
    errorText: '#e7000b',
    neutralBg: '#f3f3f7',
    successText: '#007f21',
    warningText: '#916800',
  },
});

/** Terminal — pure-black, green/red signal, sharp edges. The wallet's default. */
export const terminalDark: SemanticColors = toSemanticColors(terminalTheme, {
  popover: '#0a0a0a',
  successForeground: '#000000',
  warningForeground: '#000000',
  translucent: terminalTranslucent,
});

/** Light — the web root theme, converted from oklch to sRGB hex. */
export const light: SemanticColors = toSemanticColors(lightTheme, {
  popover: lightTheme.colors.bg,
  successForeground: '#fafafa',
  warningForeground: '#fafafa',
});

/**
 * Chain brand colors, dark-canvas variants (matching the web dark themes,
 * `--color-chain-*` in `apps/web/src/app/globals.css`).
 */
export const chainColors: Record<Chain, string> = {
  btc: '#f7931a',
  eth: '#849eff',
  stx: '#7f80ff',
  sol: '#b97cff',
  sui: '#4da2ff',
};
