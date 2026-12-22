import { getDefaultStore } from 'jotai';
import { beforeEach, expect, describe as feature, it as scenario } from 'vitest';

import { bdd } from './bdd';
import { defaultCustomTheme, THEME_SEEDS } from './custom-theme';
import {
  btcUnitAtom,
  currencyAtom,
  customThemeAtom,
  hideBalanceAtom,
  motionAtom,
  rehydrateSettings,
  resetCustomThemeAtom,
  setCustomThemeBaseAtom,
  setCustomThemeTokenAtom,
} from './settings-store';

const { given, when, then } = bdd;

const store = getDefaultStore();

beforeEach(() => {
  store.set(currencyAtom, 'usd');
  store.set(customThemeAtom, defaultCustomTheme());
});

feature('settings — custom theme', () => {
  scenario('starts seeded from the default base theme', () => {
    then('the base and its seed palette are present', () => {
      const customTheme = store.get(customThemeAtom);
      expect(customTheme.base).toBe('terminal');
      expect(customTheme.tokens).toEqual(THEME_SEEDS.terminal);
    });
  });

  scenario('an edited token is saved and persisted', () => {
    when('the background colour is changed', () =>
      store.set(setCustomThemeTokenAtom, 'background', '#123456')
    );
    then('the new value is held in state', () => {
      expect(store.get(customThemeAtom).tokens.background).toBe('#123456');
    });
    then('the value round-trips through persisted storage', () => {
      const raw = localStorage.getItem('stackr-settings');
      expect(raw).not.toBeNull();
      const persisted: { state: { customTheme: { tokens: { background: string } } } } = JSON.parse(
        raw ?? '{}'
      );
      expect(persisted.state.customTheme.tokens.background).toBe('#123456');
    });
  });

  scenario('choosing a base theme reseeds the whole palette', () => {
    given('an edited terminal palette', () =>
      store.set(setCustomThemeTokenAtom, 'primary', '#ff00ff')
    );
    when('the base switches to kraken', () => store.set(setCustomThemeBaseAtom, 'kraken'));
    then('the base and palette match the kraken seed', () => {
      const customTheme = store.get(customThemeAtom);
      expect(customTheme.base).toBe('kraken');
      expect(customTheme.tokens).toEqual(THEME_SEEDS.kraken);
    });
  });

  scenario('reset restores the base seed palette', () => {
    given('a base of leather', () => store.set(setCustomThemeBaseAtom, 'leather'));
    given('an edited foreground', () =>
      store.set(setCustomThemeTokenAtom, 'foreground', '#000000')
    );
    when('the palette is reset', () => store.set(resetCustomThemeAtom));
    then('every token returns to the leather seed', () => {
      expect(store.get(customThemeAtom).tokens).toEqual(THEME_SEEDS.leather);
    });
  });
});

feature('persisted settings migration', () => {
  scenario('invalid persisted settings fall back to safe defaults', async () => {
    given('a v1 store with a BYO key, an unknown currency and an unrecognised theme base', () =>
      localStorage.setItem(
        'stackr-settings',
        JSON.stringify({
          state: {
            etherscanApiKey: 'leftover-key',
            currency: 'doge',
            alphaVantageApiKey: 'another-leftover',
            customTheme: { base: 'not-a-theme', tokens: { background: '#abcdef' } },
          },
          version: 1,
        })
      )
    );
    when('the store rehydrates under the current version', async () => {
      await rehydrateSettings(store);
    });
    then('the removed BYO API-key fields are not written back to persisted storage', () => {
      const raw = localStorage.getItem('stackr-settings') ?? '{}';
      expect(raw).not.toContain('etherscanApiKey');
      expect(raw).not.toContain('alphaVantageApiKey');
    });
    then('the unknown currency falls back to usd', () => {
      expect(store.get(currencyAtom)).toBe('usd');
    });
    then('the unrecognised theme base resets to the default palette', () => {
      expect(store.get(customThemeAtom)).toEqual(defaultCustomTheme());
    });
  });

  scenario('a non-object persisted blob resets every field', async () => {
    given('a store whose state is not an object', () =>
      localStorage.setItem('stackr-settings', JSON.stringify({ state: null, version: 0 }))
    );
    when('the store rehydrates', async () => {
      await rehydrateSettings(store);
    });
    then('all settings return to their defaults', () => {
      expect(store.get(currencyAtom)).toBe('usd');
      expect(store.get(customThemeAtom)).toEqual(defaultCustomTheme());
    });
  });

  scenario('a non-string theme base resets to the default palette', async () => {
    given('a custom theme whose base is not a string', () =>
      localStorage.setItem(
        'stackr-settings',
        JSON.stringify({ state: { customTheme: { base: 7, tokens: {} } }, version: 0 })
      )
    );
    when('the store rehydrates', async () => {
      await rehydrateSettings(store);
    });
    then('the theme falls back to the default', () => {
      expect(store.get(customThemeAtom)).toEqual(defaultCustomTheme());
    });
  });

  scenario('a known base with a malformed token map keeps the base seed', async () => {
    given('a valid base whose tokens are not an object', () =>
      localStorage.setItem(
        'stackr-settings',
        JSON.stringify({ state: { customTheme: { base: 'kraken', tokens: 'oops' } }, version: 0 })
      )
    );
    when('the store rehydrates', async () => {
      await rehydrateSettings(store);
    });
    then('the base survives and the palette falls back to its seed', () => {
      const customTheme = store.get(customThemeAtom);
      expect(customTheme.base).toBe('kraken');
      expect(customTheme.tokens).toEqual(THEME_SEEDS.kraken);
    });
  });
});

feature('settings — derived atom subscriptions', () => {
  scenario('editing a theme token does not notify a currency subscriber', () => {
    let currencyNotifications = 0;
    const unsubscribe = store.sub(currencyAtom, () => {
      currencyNotifications += 1;
    });

    when('a theme token changes', () =>
      store.set(setCustomThemeTokenAtom, 'background', '#101010')
    );

    then('the currency subscriber is left alone', () => expect(currencyNotifications).toBe(0));
    unsubscribe();
  });

  scenario('changing the currency does notify a currency subscriber', () => {
    let currencyNotifications = 0;
    const unsubscribe = store.sub(currencyAtom, () => {
      currencyNotifications += 1;
    });

    when('the currency changes', () => store.set(currencyAtom, 'eur'));

    then('the subscriber is notified once', () => expect(currencyNotifications).toBe(1));
    unsubscribe();
  });

  scenario('hiding balances survives a reload', () => {
    given('a clean storage key', () => localStorage.removeItem('stackr-settings'));
    when('balances are hidden', () => store.set(hideBalanceAtom, true));

    then('the flag is set for this session', () => expect(store.get(hideBalanceAtom)).toBe(true));
    then('the flag reaches persisted storage', () =>
      expect(localStorage.getItem('stackr-settings') ?? '').toContain('"hideBalance":true')
    );
    when('the settings are read back after a reload', () => {
      store.set(hideBalanceAtom, false);
      localStorage.setItem(
        'stackr-settings',
        JSON.stringify({ state: { currency: 'usd', hideBalance: true }, version: 2 })
      );
      rehydrateSettings(store);
    });
    then('balances are still hidden', () => expect(store.get(hideBalanceAtom)).toBe(true));
    store.set(hideBalanceAtom, false);
  });

  scenario('a tampered hide flag falls back to showing balances', () => {
    given('a stored non-boolean flag', () =>
      localStorage.setItem(
        'stackr-settings',
        JSON.stringify({ state: { currency: 'usd', hideBalance: 'yes' }, version: 2 })
      )
    );
    when('the settings are rehydrated', () => rehydrateSettings(store));
    then('balances are shown', () => expect(store.get(hideBalanceAtom)).toBe(false));
  });
});

feature('settings: Bitcoin unit and motion', () => {
  beforeEach(() => {
    localStorage.removeItem('stackr-settings');
    rehydrateSettings(store);
  });

  scenario('a browser with nothing stored gets the defaults', () => {
    then('Bitcoin is shown in BTC', () => expect(store.get(btcUnitAtom)).toBe('btc'));
    then('motion follows the system', () => expect(store.get(motionAtom)).toBe('system'));
  });

  scenario('a blob written before the fields existed keeps its three fields', () => {
    given('a version 2 blob with a currency, a theme base and a hidden flag', () =>
      localStorage.setItem(
        'stackr-settings',
        JSON.stringify({
          state: {
            currency: 'eur',
            customTheme: { base: 'kraken', tokens: { background: '#123456' } },
            hideBalance: true,
          },
          version: 2,
        })
      )
    );
    when('the store rehydrates', () => rehydrateSettings(store));
    then('the new fields take their defaults', () => {
      expect(store.get(btcUnitAtom)).toBe('btc');
      expect(store.get(motionAtom)).toBe('system');
    });
    then('the currency, theme and hidden flag are untouched', () => {
      expect(store.get(currencyAtom)).toBe('eur');
      expect(store.get(customThemeAtom).base).toBe('kraken');
      expect(store.get(customThemeAtom).tokens.background).toBe('#123456');
      expect(store.get(hideBalanceAtom)).toBe(true);
    });
    store.set(hideBalanceAtom, false);
  });

  scenario('values outside the lists fall back without resetting the rest', () => {
    given('a blob with an unknown unit and a non-string motion', () =>
      localStorage.setItem(
        'stackr-settings',
        JSON.stringify({
          state: { currency: 'jpy', hideBalance: true, btcUnit: 'mbtc', motion: 1 },
          version: 3,
        })
      )
    );
    when('the store rehydrates', () => rehydrateSettings(store));
    then('both fields return to their defaults', () => {
      expect(store.get(btcUnitAtom)).toBe('btc');
      expect(store.get(motionAtom)).toBe('system');
    });
    then('the valid fields beside them survive', () => {
      expect(store.get(currencyAtom)).toBe('jpy');
      expect(store.get(hideBalanceAtom)).toBe(true);
    });
    store.set(hideBalanceAtom, false);
  });

  scenario('chosen values survive a reload', () => {
    when('sats and reduced motion are chosen', () => {
      store.set(btcUnitAtom, 'sats');
      store.set(motionAtom, 'reduced');
    });
    then('both reach persisted storage inside the same envelope', () => {
      const persisted: { state: { btcUnit: string; motion: string }; version: number } = JSON.parse(
        localStorage.getItem('stackr-settings') ?? '{}'
      );
      expect(persisted.state.btcUnit).toBe('sats');
      expect(persisted.state.motion).toBe('reduced');
      expect(persisted.version).toBe(3);
    });
    when('memory is cleared and the blob is read back', () => {
      const raw = localStorage.getItem('stackr-settings') ?? '';
      store.set(btcUnitAtom, 'btc');
      store.set(motionAtom, 'system');
      localStorage.setItem('stackr-settings', raw);
      rehydrateSettings(store);
    });
    then('the choices are restored', () => {
      expect(store.get(btcUnitAtom)).toBe('sats');
      expect(store.get(motionAtom)).toBe('reduced');
    });
  });

  scenario('an older build reading the newer blob still gets its three fields', () => {
    given('a blob written by this build with every field set', () => {
      store.set(currencyAtom, 'eur');
      store.set(setCustomThemeBaseAtom, 'leather');
      store.set(hideBalanceAtom, true);
      store.set(btcUnitAtom, 'sats');
      store.set(motionAtom, 'reduced');
    });
    then('the envelope state carries the three earlier fields unchanged', () => {
      const persisted: {
        state: { currency: string; customTheme: { base: string }; hideBalance: boolean };
      } = JSON.parse(localStorage.getItem('stackr-settings') ?? '{}');
      expect(persisted.state.currency).toBe('eur');
      expect(persisted.state.customTheme.base).toBe('leather');
      expect(persisted.state.hideBalance).toBe(true);
    });
    store.set(hideBalanceAtom, false);
  });

  scenario('changing the unit does not notify a currency subscriber', () => {
    let currencyNotifications = 0;
    const unsubscribe = store.sub(currencyAtom, () => {
      currencyNotifications += 1;
    });
    when('the unit and motion change', () => {
      store.set(btcUnitAtom, 'sats');
      store.set(motionAtom, 'reduced');
    });
    then('the currency subscriber is left alone', () => expect(currencyNotifications).toBe(0));
    unsubscribe();
  });
});
