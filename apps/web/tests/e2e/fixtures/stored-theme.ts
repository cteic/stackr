import type { Page } from '@playwright/test';

export const STORED_THEMES = ['terminal', 'kraken', 'leather', 'onyx', 'afterlight', 'custom'];

/**
 * Starts the test as a returning visitor who chose `theme` earlier. The value
 * is written once per browser context, before the app's own scripts run, so a
 * later reload or theme change in the same test is not overwritten.
 */
export async function storeTheme(page: Page, theme: string): Promise<void> {
  await page.addInitScript((value) => {
    if (sessionStorage.getItem('stored-theme-seeded')) return;
    localStorage.setItem('theme', value);
    sessionStorage.setItem('stored-theme-seeded', '1');
  }, theme);
}
