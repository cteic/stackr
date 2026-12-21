import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, describe as feature, it as scenario } from 'vitest';

import { bdd } from './bdd';
import {
  BASE_THEMES,
  contrastRatio,
  CUSTOM_THEME_TOKENS,
  isBaseThemeId,
  THEME_SEEDS,
} from './custom-theme';

const { given, then, and } = bdd;

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(resolve(here, '../app/globals.css'), 'utf8');

/** The custom properties one `.theme-*` block declares, keyed by property name. */
function themeBlock(name: string): Map<string, string> {
  const start = css.indexOf(`.theme-${name} {`);
  if (start === -1) throw new Error(`No .theme-${name} block in globals.css`);
  const body = css.slice(start, css.indexOf('}', start));
  const declarations = new Map<string, string>();
  for (const match of body.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)) {
    const [, property, value] = match;
    if (property !== undefined && value !== undefined) declarations.set(property, value.trim());
  }
  return declarations;
}

feature('Afterlight theme: token parity with the shipped presets', () => {
  const afterlight = themeBlock('afterlight');

  scenario('declares every token the Terminal preset declares', () => {
    const terminal = themeBlock('terminal');
    given('the Terminal and Afterlight blocks in globals.css', () => {
      expect(terminal.size).toBeGreaterThan(30);
    });
    then('no Terminal token is missing from Afterlight', () => {
      const missing = [...terminal.keys()].filter((property) => !afterlight.has(property));
      expect(missing).toEqual([]);
    });
  });

  scenario('sets its own chain colours, since it is outside the shared chain rule', () => {
    then('all five chain tokens are declared', () => {
      for (const chain of ['btc', 'eth', 'stx', 'sol', 'sui']) {
        expect(afterlight.has(`--color-chain-${chain}`)).toBe(true);
      }
    });
  });

  scenario('is offered as a Custom base whose seeds match the CSS block', () => {
    given('Afterlight is a registered base theme', () => {
      expect(isBaseThemeId('afterlight')).toBe(true);
      expect(BASE_THEMES.map((theme) => theme.id)).toContain('afterlight');
    });
    then('every editable seed equals its CSS counterpart', () => {
      for (const token of CUSTOM_THEME_TOKENS) {
        expect(afterlight.get(token.cssVar)).toBe(THEME_SEEDS.afterlight[token.key]);
      }
    });
  });

  scenario('keeps text and control colours above their contrast thresholds', () => {
    const pair = (a: string, b: string) =>
      contrastRatio(afterlight.get(a) ?? '', afterlight.get(b) ?? '') ?? 0;
    then('body text pairs clear 4.5:1', () => {
      expect(pair('--color-foreground', '--color-background')).toBeGreaterThanOrEqual(4.5);
      expect(pair('--color-muted-foreground', '--color-card')).toBeGreaterThanOrEqual(4.5);
      expect(pair('--color-primary-foreground', '--color-primary')).toBeGreaterThanOrEqual(4.5);
      expect(pair('--color-destructive-foreground', '--color-destructive')).toBeGreaterThanOrEqual(
        4.5
      );
      expect(pair('--color-success-foreground', '--color-success')).toBeGreaterThanOrEqual(4.5);
    });
    and('the input boundary clears 3:1 against a card', () => {
      expect(pair('--color-input', '--color-card')).toBeGreaterThanOrEqual(3);
    });
  });
});
