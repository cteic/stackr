import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { getDefaultStore } from 'jotai';
import { afterEach, beforeEach, expect, describe as feature, it as scenario } from 'vitest';

import { bdd } from '../lib/bdd';
import { defaultCustomTheme } from '../lib/custom-theme';
import { customThemeAtom } from '../lib/settings-store';
import { ThemePicker } from './theme-picker';
import { ThemeProvider } from './theme-provider';

const store = getDefaultStore();

const { given, when, then } = bdd;

beforeEach(() => {
  localStorage.clear();
  store.set(customThemeAtom, defaultCustomTheme());
});
afterEach(cleanup);

function renderPicker() {
  return render(
    <ThemeProvider>
      <ThemePicker />
    </ThemeProvider>
  );
}

feature('theme picker — custom entry', () => {
  scenario('the menu exposes a Custom option alongside the built-in themes', async () => {
    given('the rendered theme picker', () => renderPicker());
    when('the theme menu is opened', () =>
      fireEvent.keyDown(screen.getByLabelText('Choose theme'), { key: 'Enter' })
    );
    await then('a Custom entry is shown', async () => {
      await waitFor(() => expect(screen.getByText('Custom')).toBeTruthy());
      expect(screen.getByText('Terminal')).toBeTruthy();
    });
  });

  scenario('choosing Custom opens the editor with colour inputs', async () => {
    given('the rendered theme picker', () => renderPicker());
    when('the menu is opened', () =>
      fireEvent.keyDown(screen.getByLabelText('Choose theme'), { key: 'Enter' })
    );
    await when('the Custom entry is activated', async () => {
      const custom = await screen.findByText('Custom');
      fireEvent.click(custom);
    });
    await then('the editor surfaces a base selector and colour inputs', async () => {
      await waitFor(() => expect(screen.getByLabelText('Base theme')).toBeTruthy());
      expect(screen.getByLabelText('Background')).toBeTruthy();
    });
  });
});

feature('theme picker: Afterlight preset', () => {
  scenario('Afterlight is offered and selecting it applies its theme class', async () => {
    given('the rendered theme picker', () => renderPicker());
    when('the theme menu is opened', () =>
      fireEvent.keyDown(screen.getByLabelText('Choose theme'), { key: 'Enter' })
    );
    await when('the Afterlight entry is activated', async () => {
      fireEvent.click(await screen.findByText('Afterlight'));
    });
    await then('the root carries the Afterlight class and no other preset', async () => {
      await waitFor(() =>
        expect(document.documentElement.classList.contains('theme-afterlight')).toBe(true)
      );
      expect(document.documentElement.classList.contains('theme-terminal')).toBe(false);
      expect(localStorage.getItem('theme')).toBe('afterlight');
    });
  });

  scenario('a first visit with nothing stored gets Afterlight', async () => {
    given('the rendered theme picker with empty storage', () => renderPicker());
    await then('the Afterlight class is applied, not Terminal', async () => {
      await waitFor(() =>
        expect(document.documentElement.classList.contains('theme-afterlight')).toBe(true)
      );
      expect(document.documentElement.classList.contains('theme-terminal')).toBe(false);
    });
    then('the default is not written to storage as if it were a choice', () =>
      expect(localStorage.getItem('theme')).toBeNull()
    );
  });
});

const STORED_CLASSES = [
  { id: 'terminal', className: 'theme-terminal' },
  { id: 'kraken', className: 'theme-kraken' },
  { id: 'leather', className: 'theme-leather' },
  { id: 'onyx', className: 'theme-onyx' },
  { id: 'afterlight', className: 'theme-afterlight' },
  // Custom paints the Terminal canvas and overlays its own tokens.
  { id: 'custom', className: 'theme-terminal' },
] as const;

feature('theme provider: a stored theme outlives the first-visit default', () => {
  for (const { id, className } of STORED_CLASSES) {
    scenario(`a stored ${id} theme is applied and left untouched across a reload`, async () => {
      given(`a visitor who stored ${id} earlier`, () => localStorage.setItem('theme', id));
      when('the app mounts', () => renderPicker());
      await then('the root carries the class of the stored theme', async () => {
        await waitFor(() =>
          expect(document.documentElement.classList.contains(className)).toBe(true)
        );
        if (className !== 'theme-afterlight') {
          expect(document.documentElement.classList.contains('theme-afterlight')).toBe(false);
        }
      });
      then('the stored value is unchanged', () => expect(localStorage.getItem('theme')).toBe(id));
      when('the app is torn down and mounted again, as a reload does', () => {
        cleanup();
        renderPicker();
      });
      await then('the same theme is applied and still stored', async () => {
        await waitFor(() =>
          expect(document.documentElement.classList.contains(className)).toBe(true)
        );
        expect(localStorage.getItem('theme')).toBe(id);
      });
    });
  }
});
