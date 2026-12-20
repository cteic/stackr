import { describe, expect, it, vi } from 'vitest';

// The real modules pull in react-native, which does not load under node. The
// shared wallet-ui config only passes plain objects through these helpers, so
// identity stand-ins keep the values the app ships.
vi.mock('@tamagui/animations-react-native', () => ({
  createAnimations: (value: unknown) => value,
}));
vi.mock('@tamagui/shorthands', () => ({
  shorthands: {},
}));
vi.mock('tamagui', () => ({
  isWeb: false,
  createFont: (value: unknown) => value,
  createTokens: (value: unknown) => value,
  createTamagui: (value: unknown) => value,
}));

const { config } = await import('@stackr/wallet-ui/tamagui.config');

describe('mobile Tamagui config', () => {
  it('keeps every body text size readable', () => {
    const sizes = Object.values(config.fonts.body.size);
    expect(Math.min(...sizes.map(Number))).toBeGreaterThanOrEqual(11);
  });

  it('steps every body text size up from the one below', () => {
    const sizes = Object.entries(config.fonts.body.size)
      .map(([step, size]) => [Number(step), Number(size)])
      .filter(([step]) => Number.isFinite(step))
      .sort(([a], [b]) => a - b)
      .map(([, size]) => size);
    sizes.slice(1).forEach((size, index) => {
      expect(size).toBeGreaterThan(sizes[index]);
    });
  });

  it('keeps the recovery phrase word number and word readable', () => {
    // Backup screen: the word number is a Label (mono size 2), the word a Value at size 3.
    expect(Number(config.fonts.mono.size[2])).toBeGreaterThanOrEqual(11);
    expect(Number(config.fonts.mono.size[3])).toBeGreaterThanOrEqual(13);
  });

  it('gives the dark theme primary and accent colours for Spinner and actions', () => {
    expect(config.themes.dark.primary).toBe('#00d68f');
    expect(config.themes.dark.accent).toBeTruthy();
  });
});
