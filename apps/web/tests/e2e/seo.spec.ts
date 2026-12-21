import { expect, test } from '@playwright/test';

const PUBLIC_PAGES = [
  '/holdings',
  '/market',
  '/stock-to-flow',
  '/collectibles',
  '/wallet/add',
  '/trade',
  '/privacy',
  '/terms',
  '/support',
];

for (const path of PUBLIC_PAGES) {
  test(`${path} describes itself, not the home page, to a link preview`, async ({ page }) => {
    await page.goto(path);

    const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
    const ogUrl = await page.locator('meta[property="og:url"]').getAttribute('content');
    const ogTitle = await page.locator('meta[property="og:title"]').getAttribute('content');
    const ogDescription = await page
      .locator('meta[property="og:description"]')
      .getAttribute('content');
    const description = await page.locator('meta[name="description"]').getAttribute('content');

    expect(canonical).toMatch(new RegExp(`${path}$`));
    expect(ogUrl).toBe(canonical);
    expect(ogTitle).toBe(await page.title());
    expect(ogDescription).toBe(description);
    await expect(page.locator('meta[property="og:image"]')).toHaveCount(1);
  });
}

test('/wallet redirects to the add-wallet page instead of a 404', async ({ page }) => {
  await page.goto('/wallet');

  await expect(page).toHaveURL(/\/wallet\/add$/);
  await expect(page.getByRole('heading', { name: 'Add Wallet' })).toBeVisible();
});

test('the support page publishes its questions as structured data', async ({ page }) => {
  await page.goto('/support');

  const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
  expect(blocks.some((block) => block.includes('"@type":"FAQPage"'))).toBe(true);
});
