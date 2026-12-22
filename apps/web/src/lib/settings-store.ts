import { CurrencySchema } from '@stackr/models';
import type { Currency } from '@stackr/models';
import { atom } from 'jotai';

import {
  CUSTOM_THEME_TOKENS,
  defaultCustomTheme,
  isBaseThemeId,
  THEME_SEEDS,
  type BaseThemeId,
  type CustomTheme,
  type CustomThemeTokenKey,
} from './custom-theme';
import { persistedAtom } from './persisted-atom';

// v1 added persisted-state validation. v2 dropped the BYO Etherscan / Alpha
// Vantage API-key fields: those keys are now app-owned and applied server-side
// by the `/api/etherscan` and `/api/stocks` proxies, so the migration strips
// them from any older persisted blob. The migration still re-checks each
// surviving field against its domain rules so tampered or stale localStorage
// can't rehydrate an invalid currency or a half-formed custom theme.
const PERSIST_VERSION = 3;

// v3 added `btcUnit` and `motion`. Both are optional on disk: a blob without
// them, or with a value outside the lists below, reads back as the default.
// An older build runs its own migration over a v3 blob and still finds its
// three fields, so a rollback keeps currency, theme and the hide flag.
export const BTC_UNITS = ['btc', 'sats'] as const;
export type BtcUnit = (typeof BTC_UNITS)[number];
export const MOTION_PREFERENCES = ['system', 'reduced'] as const;
export type MotionPreference = (typeof MOTION_PREFERENCES)[number];

export function isBtcUnit(value: unknown): value is BtcUnit {
  return BTC_UNITS.some((unit) => unit === value);
}

export function isMotionPreference(value: unknown): value is MotionPreference {
  return MOTION_PREFERENCES.some((motion) => motion === value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

// Rebuild a custom theme from persisted state, falling back to known-good
// values: an unrecognised base resets to the default theme, and any missing or
// non-string token falls back to its base seed rather than leaving the palette
// partially undefined.
function sanitizeCustomTheme(value: unknown): CustomTheme {
  if (!isRecord(value) || typeof value.base !== 'string' || !isBaseThemeId(value.base)) {
    return defaultCustomTheme();
  }
  const base = value.base;
  const tokens = { ...THEME_SEEDS[base] };
  if (isRecord(value.tokens)) {
    for (const { key } of CUSTOM_THEME_TOKENS) {
      const token = value.tokens[key];
      if (typeof token === 'string') tokens[key] = token;
    }
  }
  return { base, tokens };
}

/** The fields that survive a reload. */
interface PersistedSettings {
  currency: Currency;
  customTheme: CustomTheme;
  hideBalance: boolean;
  btcUnit: BtcUnit;
  motion: MotionPreference;
}

function defaultSettings(): PersistedSettings {
  return {
    currency: 'usd',
    customTheme: defaultCustomTheme(),
    hideBalance: false,
    btcUnit: 'btc',
    motion: 'system',
  };
}

// v2 also drops the removed `etherscanApiKey` / `alphaVantageApiKey` fields:
// they are simply not read back out, so any value an older blob carried is
// discarded rather than rehydrated.
function migrateSettings(persisted: unknown): PersistedSettings {
  if (!isRecord(persisted)) return defaultSettings();
  const currency = CurrencySchema.safeParse(persisted.currency);
  return {
    currency: currency.success ? currency.data : 'usd',
    customTheme: sanitizeCustomTheme(persisted.customTheme),
    hideBalance: persisted.hideBalance === true,
    btcUnit: isBtcUnit(persisted.btcUnit) ? persisted.btcUnit : 'btc',
    motion: isMotionPreference(persisted.motion) ? persisted.motion : 'system',
  };
}

const { valueAtom: settingsAtom, rehydrate: rehydrateSettings } = persistedAtom(
  'stackr-settings',
  PERSIST_VERSION,
  defaultSettings(),
  migrateSettings
);

export { settingsAtom, rehydrateSettings };

/**
 * One atom per field, derived from the single persisted blob.
 *
 * Splitting them is what keeps a subscription narrow: the header reads
 * `currencyAtom` only, so editing a theme token republishes `settingsAtom` but
 * leaves the header alone. Jotai compares a derived atom's recomputed value
 * with `Object.is` and skips the notification when it is unchanged, so a
 * currency string that did not move re-renders nothing.
 */
export const currencyAtom = atom(
  (get) => get(settingsAtom).currency,
  (get, set, currency: Currency) => {
    set(settingsAtom, { ...get(settingsAtom), currency });
  }
);

export const customThemeAtom = atom(
  (get) => get(settingsAtom).customTheme,
  (get, set, customTheme: CustomTheme) => {
    set(settingsAtom, { ...get(settingsAtom), customTheme });
  }
);

/** Whether fiat and coin amounts are masked. Survives a reload like other settings. */
export const hideBalanceAtom = atom(
  (get) => get(settingsAtom).hideBalance,
  (get, set, hideBalance: boolean) => {
    set(settingsAtom, { ...get(settingsAtom), hideBalance });
  }
);

/** How Bitcoin amounts are written. It never applies to another chain or to fiat. */
export const btcUnitAtom = atom(
  (get) => get(settingsAtom).btcUnit,
  (get, set, btcUnit: BtcUnit) => {
    set(settingsAtom, { ...get(settingsAtom), btcUnit });
  }
);

/** `reduced` asks for stills whatever the operating system reports. */
export const motionAtom = atom(
  (get) => get(settingsAtom).motion,
  (get, set, motion: MotionPreference) => {
    set(settingsAtom, { ...get(settingsAtom), motion });
  }
);

export const toggleHideBalanceAtom = atom(null, (get, set) => {
  set(hideBalanceAtom, !get(hideBalanceAtom));
});

/** Picking a base reseeds the palette — the base theme is the starting point. */
export const setCustomThemeBaseAtom = atom(null, (_get, set, base: BaseThemeId) => {
  set(customThemeAtom, { base, tokens: { ...THEME_SEEDS[base] } });
});

export const setCustomThemeTokenAtom = atom(
  null,
  (get, set, key: CustomThemeTokenKey, value: string) => {
    const current = get(customThemeAtom);
    set(customThemeAtom, { ...current, tokens: { ...current.tokens, [key]: value } });
  }
);

export const resetCustomThemeAtom = atom(null, (get, set) => {
  const current = get(customThemeAtom);
  set(customThemeAtom, { ...current, tokens: { ...THEME_SEEDS[current.base] } });
});
