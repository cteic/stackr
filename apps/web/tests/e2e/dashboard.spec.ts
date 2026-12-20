import { expect, test } from '@playwright/test';

test('dashboard page loads', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Portfolio' })).toBeVisible();
});

test('shows the first-run hero when nothing is tracked', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Get started' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Load demo portfolio' })).toBeVisible();
});

test('navigates to add wallet page', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Add a wallet' }).click();
  await expect(page).toHaveURL(/\/wallet\/add/);
  await expect(page.getByRole('heading', { name: 'Add Wallet' })).toBeVisible();
});

test('marks the current page in the header nav', async ({ page, browserName }) => {
  test.skip(
    browserName === 'webkit',
    'CTE-364: WebKit narrows the xl media query by the styled scrollbar, so the full nav is hidden at 1280px.'
  );
  await page.goto('/holdings');
  const holdingsLink = page.getByRole('link', { name: 'Holdings' });
  await expect(holdingsLink).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('link', { name: 'Markets' })).not.toHaveAttribute('aria-current');

  await page.getByRole('link', { name: 'Markets' }).click();
  await expect(page).toHaveURL(/\/market/);
  await expect(page.getByRole('link', { name: 'Markets' })).toHaveAttribute('aria-current', 'page');
  await expect(holdingsLink).not.toHaveAttribute('aria-current');
});

for (const width of [375, 768, 1440]) {
  test(`keeps wallet activity and primary pages aligned at ${width}px`, async ({
    page,
    browserName,
  }) => {
    test.skip(
      browserName === 'webkit',
      'CTE-364: the styled scrollbar takes 8px of width in WebKit, so main narrows on pages that scroll.'
    );
    await page.setViewportSize({ width, height: 900 });
    test.setTimeout(90_000);
    let reference: { x: number; width: number; padding: string } | undefined;
    for (const path of [
      '/',
      '/wallet/btc/bc1qdemo0000000000000000000000000000000001',
      '/holdings',
      '/collectibles',
      '/market',
      '/labs/explain',
      '/account',
      '/settings',
    ]) {
      await page.goto(path);
      const main = page.getByRole('main');
      await expect(main).toBeVisible();
      const bounds = await main.evaluate((element) => {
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
