import { describe, expect, it } from 'vitest';

import { isBrowserWithOrigin } from './runtime.js';

describe('isBrowserWithOrigin', () => {
  it('returns true in a standard browser DOM environment', () => {
    expect(
      isBrowserWithOrigin({ hasWindow: true, hasDocument: true, navigatorProduct: 'Gecko' })
    ).toBe(true);
  });

  it('returns false in React Native (window defined, no document)', () => {
    expect(
      isBrowserWithOrigin({
        hasWindow: true,
        hasDocument: false,
        navigatorProduct: 'ReactNative',
      })
    ).toBe(false);
  });

  it('returns false in React Native even if a shim defines document', () => {
    expect(
      isBrowserWithOrigin({
        hasWindow: true,
        hasDocument: true,
        navigatorProduct: 'ReactNative',
      })
    ).toBe(false);
  });

  it('returns false in Node SSR / worker environments', () => {
    expect(isBrowserWithOrigin({ hasWindow: false, hasDocument: false })).toBe(false);
  });
});
