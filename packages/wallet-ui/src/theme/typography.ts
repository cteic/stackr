import { createFont, isWeb } from 'tamagui';

import {
  detectWalletPlatform,
  resolvePlatformFontFamilies,
  type WalletPlatform,
} from './platform-fonts';

export { detectWalletPlatform, resolvePlatformFontFamilies, type WalletPlatform };

const ANDROID_BODY_FACES = {
  400: { normal: 'sans-serif' },
  500: { normal: 'sans-serif-medium' },
  600: { normal: 'sans-serif-medium' },
  700: { normal: 'sans-serif-medium' },
};

const currentPlatform = detectWalletPlatform(isWeb);
const families = resolvePlatformFontFamilies(currentPlatform);

const TYPE_SCALE = {
  size: {
    1: 11,
    2: 12,
    3: 13,
    4: 15,
    5: 17,
    6: 20,
    7: 24,
    8: 30,
    9: 38,
    true: 15,
  },
  lineHeight: {
    1: 16,
    2: 18,
    3: 20,
    4: 22,
    5: 25,
    6: 28,
    7: 32,
    8: 38,
    9: 46,
    true: 22,
  },
  weight: {
    1: '400',
    4: '400',
    6: '500',
    8: '600',
    true: '400',
  },
  letterSpacing: {
    1: 0,
    4: 0,
    8: -0.5,
    true: 0,
  },
} as const;

export const monoFont = createFont({
  family: families.mono,
  ...TYPE_SCALE,
});

export const bodyFont = createFont({
  family: families.body,
  ...(currentPlatform === 'android' && families.body === 'sans-serif'
    ? { face: ANDROID_BODY_FACES }
    : {}),
  ...TYPE_SCALE,
});
