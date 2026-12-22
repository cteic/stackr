import { expect, test } from '@playwright/test';

import { storeTheme } from './fixtures/stored-theme';
import { storeDemoWallet } from './fixtures/stored-wallets';

test('a first visit loads the Afterlight landing', async ({ page }) => {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { level: 1 }).getByAltText('Stack sats. Stay human.')
  ).toBeVisible();
});

test('dashboard page loads for a visitor with a stored Terminal theme', async ({ page }) => {
  await storeTheme(page, 'terminal');
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Portfolio' })).toBeVisible();
});

test('shows the first-run hero when nothing is tracked', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Get started' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Load demo portfolio' })).toBeVisible();
});

test('a first visit reaches the add wallet page from the landing', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Watch a wallet' }).click();
  await expect(page).toHaveURL(/\/wallet\/add/);
  await expect(page.getByRole('heading', { name: 'Add Wallet' })).toBeVisible();
});

test('navigates to add wallet page from the Terminal first-run hero', async ({ page }) => {
  await storeTheme(page, 'terminal');
  await page.goto('/');
  await page.getByRole('link', { name: 'Add a wallet' }).click();
  await expect(page).toHaveURL(/\/wallet\/add/);
  await expect(page.getByRole('heading', { name: 'Add Wallet' })).toBeVisible();
});

test('marks the current page in the header nav', async ({ page }) => {
  // Clear of the xl breakpoint in every engine. WebKit counts the styled
  // scrollbar against the media query, so at 1280px it shows the menu button.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/holdings');
  const holdingsLink = page.getByRole('link', { name: 'Holdings' });
  await expect(holdingsLink).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('link', { name: 'Markets' })).not.toHaveAttribute('aria-current');

  await page.getByRole('link', { name: 'Markets' }).click();
  // The first visit to /market can wait on the dev server compiling it.
  await expect(page).toHaveURL(/\/market/, { timeout: 15_000 });
  await expect(page.getByRole('link', { name: 'Markets' })).toHaveAttribute('aria-current', 'page');
  await expect(holdingsLink).not.toHaveAttribute('aria-current');
});

for (const width of [375, 768, 1440]) {
  test(`keeps wallet activity and primary pages aligned at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    test.setTimeout(90_000);
    // With nothing tracked, `/` is a full-bleed first-visit page with no page
    // shell. The pages compared here are the workspace, so one wallet is held.
    await storeDemoWallet(page);
    let reference: { x: number; width: number; padding: string } | undefined;
    for (const path of [
      '/',
      '/wallet/btc/bc1qdemo0000000000000000000000000000000001',
      '/holdings',
      '/collectibles',
      // From the xl breakpoint Markets is a full-window cockpit, not a column.
      ...(width < 1280 ? ['/market'] : []),
      '/labs/explain',
      '/account',
      '/settings',
    ]) {
      await page.goto(path);
      const main = page.getByRole('main');
      await expect(main).toBeVisible();
      // Give every page a scrollbar, so pages are compared in one state. WebKit
      // gives the styled scrollbar layout width, so a page that scrolls would
      // otherwise have a narrower main than one that does not. Measure a frame
      // later, once the media queries match the narrower page.
      const bounds = await main.evaluate(async (element) => {
        document.documentElement.style.overflowY = 'scroll';
        await new Promise((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(resolve));
        });
        const { x, width: rectWidth } = element.getBoundingClientRect();
        return { x, width: rectWidth, padding: getComputedStyle(element).paddingLeft };
      });
      reference ??= bounds;
      expect(bounds, path).toEqual(reference);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth
        ),
        path
      ).toBe(0);
    }
  });
}
