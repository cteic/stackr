import { describe, expect, it } from 'vitest';

import { detectWalletPlatform, resolvePlatformFontFamilies } from './platform-fonts';

describe('detectWalletPlatform', () => {
  it('prefers web when isWebRuntime is true and EXPO_OS is unset', () => {
    expect(detectWalletPlatform(true)).toBe('web');
  });

  it('defaults to ios on native runtimes when EXPO_OS is unset', () => {
    expect(detectWalletPlatform(false)).toBe('ios');
  });
});

describe('resolvePlatformFontFamilies', () => {
  it('uses built-in Menlo and System on iOS', () => {
    expect(resolvePlatformFontFamilies('ios')).toEqual({
      body: 'System',
      mono: 'Menlo',
    });
  });

  it('uses built-in monospace and sans-serif on Android', () => {
    expect(resolvePlatformFontFamilies('android')).toEqual({
      body: 'sans-serif',
      mono: 'monospace',
    });
  });

  it('uses IBM Plex Mono CSS stack on web', () => {
    const fonts = resolvePlatformFontFamilies('web');
    expect(fonts.mono).toContain('IBM Plex Mono');
    expect(fonts.body).toContain('IBM Plex Mono');
  });
});
