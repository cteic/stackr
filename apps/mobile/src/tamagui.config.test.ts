import { describe, expect, it, vi } from 'vitest';

// The real modules pull in react-native, which does not load under node. The
// config only passes plain objects through these helpers, so identity stand-ins
// keep the values the app ships.
vi.mock('@tamagui/animations-react-native', () => ({
  createAnimations: (value: unknown) => value,
}));
vi.mock('tamagui', () => ({
  createFont: (value: unknown) => value,
  createTokens: (value: unknown) => value,
  createTamagui: (value: unknown) => value,
}));

const { config } = await import('./tamagui.config');

describe('mobile Tamagui config', () => {
  it('keeps every body text size readable', () => {
    const sizes = Object.values(config.fonts.body.size);
    expect(Math.min(...sizes.map(Number))).toBeGreaterThanOrEqual(11);
  });

  it('steps every body text size up from the one below', () => {
    const sizes = Object.entries(config.fonts.body.size)
      .map(([step, size]) => [Number(step), Number(size)])
      .sort(([a], [b]) => a - b)
      .map(([, size]) => size);
    sizes.slice(1).forEach((size, index) => {
      expect(size).toBeGreaterThan(sizes[index]);
    });
  });

  it('gives the theme an accent colour, which Spinner reads by name', () => {
    expect(config.themes.dark.accent).toBe('#ff9f0a');
  });
});
