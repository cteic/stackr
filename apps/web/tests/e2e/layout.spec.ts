import { expect, test, type Page } from '@playwright/test';

import { storeTheme } from './fixtures/stored-theme';

const now = Date.now();
const mockPrices = Array.from({ length: 24 }, (_, i) => [
  now - (23 - i) * 3_600_000,
  50_000 + i * 100,
]);

async function mockCoinGecko(page: Page) {
  await page.route('**/api.coingecko.com/**', (route) =>
    route.fulfill({ json: { prices: mockPrices } })
  );
}

/** How far the page is wider than the window. 0 means no sideways scroll. */
async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
}

// Widths either side of each header breakpoint. The header used to switch to
// its full desktop nav at 768px, where it needed about 1100px, so the page
// scrolled sideways and the content sat off-centre.
const WIDTHS = [375, 640, 800, 900, 1024, 1100, 1280];

for (const width of WIDTHS) {
  test(`the first-visit page does not scroll sideways at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Launch demo' })).toBeVisible();
    expect(await horizontalOverflow(page)).toBe(0);
  });

  test(`the portfolio page does not scroll sideways at ${String(width)}px with a stored Terminal theme`, async ({
    page,
  }) => {
    await storeTheme(page, 'terminal');
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Portfolio' })).toBeVisible();
    expect(await horizontalOverflow(page)).toBe(0);
  });

  test(`the markets page does not scroll sideways at ${String(width)}px`, async ({ page }) => {
    await mockCoinGecko(page);
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/market');
    await page.getByRole('button', { name: 'Live' }).click();
    await expect(page.getByText('Depth Chart ·')).toBeVisible();
    expect(await horizontalOverflow(page)).toBe(0);
  });
}

// Below the xl breakpoint the panels stack and keep their own heights. From xl
// up the markets page is a full-window terminal, covered in markets.spec.ts.
test('the price chart card is not stretched to the height of the order book', async ({ page }) => {
  await mockCoinGecko(page);
  await page.setViewportSize({ width: 1100, height: 900 });
  await page.goto('/market');
  await page.getByRole('button', { name: 'Live' }).click();
  await expect(page.getByText('Order Book · BTC/USD')).toBeVisible();

  const chart = page.getByTestId('price-chart');
  await expect(chart.locator('svg')).toBeVisible();
  const chartBox = await chart.boundingBox();
  const cardBox = await chart.locator('xpath=ancestor::*[contains(@class,"p-4")][1]').boundingBox();
  if (!chartBox || !cardBox) throw new Error('chart or its card has no layout box');

  // Header row plus padding is under 100px. Before the fix the card grew to
  // match the order book and left several hundred pixels empty.
  expect(cardBox.height - chartBox.height).toBeLessThan(100);
  // The synthetic data badge must not stretch the card either: the only empty
  // space under the chart is the card's bottom padding.
  const emptyBelowChart = cardBox.y + cardBox.height - (chartBox.y + chartBox.height);
  expect(emptyBelowChart).toBeLessThan(40);
});

test('the full nav shows on a wide screen and the menu button on a narrow one', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Get started' })).toBeVisible();
  // WebKit gives the styled scrollbar layout width and counts it against the xl
  // media query. Widen the window by the scrollbar so the page itself is 1280px
  // wide, the xl breakpoint, in every engine.
  const scrollbar = await page.evaluate(
    () => window.innerWidth - document.documentElement.clientWidth
  );
  await page.setViewportSize({ width: 1280 + scrollbar, height: 800 });
  expect(await page.evaluate(() => document.documentElement.clientWidth)).toBe(1280);
  await expect(page.getByRole('link', { name: 'Holdings' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open menu' })).toBeHidden();

  await page.setViewportSize({ width: 900, height: 800 });
  await expect(page.getByRole('link', { name: 'Holdings' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Open menu' })).toBeVisible();
});
