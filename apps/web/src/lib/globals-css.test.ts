import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(import.meta.dirname, '../app/globals.css'), 'utf8');

const THEMES = ['terminal', 'kraken', 'leather', 'onyx'];

/** The body of the first rule written as `selector {`. */
function ruleBody(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  if (start === -1) throw new Error(`no rule for ${selector}`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  return css.slice(open + 1, close);
}

/** The custom property a declaration reads, for example `--color-muted-foreground`. */
function tokenIn(body: string, property: string): string {
  const match = new RegExp(`${property}:\\s*var\\((--[\\w-]+)\\)`).exec(body);
  if (!match?.[1]) throw new Error(`no var() for ${property}`);
  return match[1];
}

/** A token's value from the first `.theme-<name> {` block that sets it. */
function themeToken(theme: string, token: string): string {
  for (const block of css.matchAll(new RegExp(`^\\.theme-${theme} \\{([^}]*)\\}`, 'gm'))) {
    const match = new RegExp(`${token}:\\s*([^;]+);`).exec(block[1] ?? '');
    if (match?.[1]) return match[1].trim();
  }
  throw new Error(`${theme} does not define ${token}`);
}

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

function parseColor(value: string): Rgba {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(value);
  if (hex) {
    return {
      r: Number.parseInt(hex[1] ?? '', 16),
      g: Number.parseInt(hex[2] ?? '', 16),
      b: Number.parseInt(hex[3] ?? '', 16),
      a: 1,
    };
  }
  const rgba = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(value);
  if (rgba) {
    return { r: Number(rgba[1]), g: Number(rgba[2]), b: Number(rgba[3]), a: Number(rgba[4]) };
  }
  throw new Error(`unsupported colour ${value}`);
}

function composite(top: Rgba, under: Rgba): Rgba {
  const mix = (front: number, back: number) => front * top.a + back * (1 - top.a);
  return { r: mix(top.r, under.r), g: mix(top.g, under.g), b: mix(top.b, under.b), a: 1 };
}

function luminance({ r, g, b }: Rgba): number {
  const linear = (channel: number) => {
    const s = channel / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** WCAG contrast of a theme token, composited over the theme's page background. */
function tokenContrast(theme: string, token: string): number {
  const background = parseColor(themeToken(theme, '--color-background'));
  const front = luminance(composite(parseColor(themeToken(theme, token)), background));
  const back = luminance(background);
  return (Math.max(front, back) + 0.05) / (Math.min(front, back) + 0.05);
}

const thumbToken = tokenIn(ruleBody('  ::-webkit-scrollbar-thumb'), 'background-color');
const hoverToken = tokenIn(ruleBody('  ::-webkit-scrollbar-thumb:hover'), 'background-color');

describe('apps/web/src/app/globals.css scrollbar theme tokens', () => {
  it('defines theme-token scrollbar rules for standard and WebKit engines', () => {
    expect(css).toContain('scrollbar-width: thin');
    expect(css).toContain('::-webkit-scrollbar');
    expect(css).toContain('::-webkit-scrollbar-thumb');
    expect(css).toContain('border-radius: var(--radius-sm)');
    expect(css).toContain('::-webkit-scrollbar-thumb:hover');
  });

  it('keeps the scrollbar 8px wide', () => {
    const body = ruleBody('  ::-webkit-scrollbar');
    expect(body).toContain('width: 8px');
    expect(body).toContain('height: 8px');
  });

  it('gives Firefox the same thumb token as WebKit', () => {
    const firefox = /scrollbar-color:\s*var\((--[\w-]+)\)\s+transparent/.exec(css)?.[1];
    expect(firefox).toBe(thumbToken);
  });

  it.each(THEMES)('draws a thumb with at least 3:1 contrast in the %s theme', (theme) => {
    expect(tokenContrast(theme, thumbToken)).toBeGreaterThanOrEqual(3);
  });

  it.each(THEMES)('makes the hovered thumb stand out more in the %s theme', (theme) => {
    expect(tokenContrast(theme, hoverToken)).toBeGreaterThan(tokenContrast(theme, thumbToken));
  });
});

describe('motion rules', () => {
  /** Every selector list whose rule body is exactly `animation: none;`. */
  function stillSelectors(): string {
    return [...css.matchAll(/([^{}]+)\{\s*animation: none;\s*(?:transition: none;\s*)?\}/g)]
      .map((match) => (match[1] ?? '').replace(/\s+/g, ' ').trim())
      .join(' || ');
  }

  it('lets the stored Reduced setting stop the coins in every theme', () => {
    expect(stillSelectors()).toContain(":root[data-motion='reduced'] .chain-coin");
  });

  it('lets the stored Reduced setting stop the Afterlight scene effects', () => {
    expect(stillSelectors()).toContain(
      ":root[data-motion='reduced'] .theme-afterlight [data-afterlight-fx]"
    );
  });

  it('ties the pause control to the coins only under the Afterlight class', () => {
    const selectors = stillSelectors();
    expect(selectors).toContain(':root[data-motion-paused].theme-afterlight .chain-coin');
    const pausedRules = [...css.matchAll(/^[^{}\n]*data-motion-paused[^{}\n]*$/gm)].map(
      (match) => match[0]
    );
    expect(pausedRules.length).toBeGreaterThan(0);
    pausedRules.forEach((selector) => expect(selector).toContain('.theme-afterlight'));
  });

  it('leaves the default coin animation in place for every theme', () => {
    expect(ruleBody('.chain-coin')).toContain('animation: chain-coin-bob');
  });
});
