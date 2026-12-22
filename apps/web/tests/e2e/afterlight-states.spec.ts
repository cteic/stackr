import { expect, test, type Locator, type Page } from '@playwright/test';

import {
  DEMO_VAULT,
  horizontalOverflow,
  measureLegibility,
  mockPortfolioSources,
  SPENDING,
  storePortfolio,
  VAULT,
  type Legibility,
} from './fixtures/portfolio-sources';
import { storeTheme } from './fixtures/stored-theme';

// The portfolio's own states on the real `/` route, under a stored Afterlight
// theme. Every remote source is answered locally, so each state is exact.

const INCOMPLETE = 'Some balances or quotes are unavailable. Totals exclude missing values.';

const VIEWPORTS = [
  { name: 'desktop 1440x1000', width: 1440, height: 1000 },
  { name: 'phone 390x844', width: 390, height: 844 },
];

function legibility(locator: Locator): Promise<Legibility> {
  return locator.evaluate(measureLegibility);
}

/** A figure a visitor must be able to read: clear contrast and nothing cut off. */
async function expectLegible(locator: Locator) {
  await expect(locator).toBeVisible();
  const measured = await legibility(locator);
  expect(measured.contrast).toBeGreaterThanOrEqual(4.5);
  expect(measured.clipped).toBe(false);
}

function summary(page: Page): Locator {
  return page
    .getByRole('main')
    .locator('div')
    .filter({ has: page.getByRole('heading', { name: 'Total Portfolio Value' }) })
    .last();
}

for (const viewport of VIEWPORTS) {
  test.describe(`Afterlight portfolio states at ${viewport.name}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test.beforeEach(async ({ page }) => {
      await storeTheme(page, 'afterlight');
      // Artwork is refused, so every check below holds with the art absent.
      await page.route('**/afterlight/**', (route) => route.abort());
    });

    test('while sources are slow the page shows placeholders, then the figures', async ({
      page,
    }) => {
      await storePortfolio(page, { wallets: [VAULT, SPENDING], stock: true });
      const control = await mockPortfolioSources(page, {
        balances: { [VAULT.address]: 'hold', [SPENDING.address]: 'hold' },
        prices: 'hold',
        quote: 'hold',
      });
      await page.goto('/');
      await expect(page.locator('html')).toHaveClass(/theme-afterlight/);
      await expect(page.getByText('Fixture vault')).toBeVisible();
      const placeholder = summary(page).locator('.animate-shimmer');
      await expect(placeholder).toHaveCount(1);
      await expect(placeholder).toBeVisible();
      const placeholderBox = await placeholder.boundingBox();
      expect(placeholderBox?.width ?? 0).toBeGreaterThan(0);
      expect(placeholderBox?.height ?? 0).toBeGreaterThan(0);
      await expect(page.getByText(INCOMPLETE)).toHaveCount(0);
      await expect(page.getByText("Couldn't load")).toHaveCount(0);
      expect(await horizontalOverflow(page)).toBe(0);

      control.release();
      await expectLegible(summary(page).getByText('$41,205.00'));
      await expect(summary(page).locator('.animate-shimmer')).toHaveCount(0);
      await expect(page.getByText(INCOMPLETE)).toHaveCount(0);
      expect(await horizontalOverflow(page)).toBe(0);
    });

    test('a wallet that holds nothing reads as zero, not as missing', async ({ page }) => {
      await storePortfolio(page, { wallets: [VAULT] });
      await mockPortfolioSources(page, {
        balances: { [VAULT.address]: 'zero' },
        prices: 'ok',
        quote: 'ok',
      });
      await page.goto('/');
      await expectLegible(summary(page).getByText('$0.00'));
      await expectLegible(page.getByRole('main').getByText('0.00000000 BTC'));
      await expect(page.getByText(INCOMPLETE)).toHaveCount(0);
      await expect(page.getByText("Couldn't load")).toHaveCount(0);
      expect(await horizontalOverflow(page)).toBe(0);
    });

    test('one blocked wallet and one blocked quote are labelled, and Retry asks only for them', async ({
      page,
    }) => {
      await storePortfolio(page, { wallets: [VAULT, SPENDING], stock: true });
      const control = await mockPortfolioSources(page, {
        balances: { [SPENDING.address]: 'fail' },
        prices: 'ok',
        quote: 'fail',
      });
      await page.goto('/');

      const label = page.getByRole('status').filter({ hasText: INCOMPLETE });
      await expect(label).toBeVisible({ timeout: 20_000 });
      await expectLegible(label.getByText(INCOMPLETE));
      // The total counts what did load and leaves the rest out.
      await expectLegible(summary(page).getByText('$20,000.00'));
      await expectLegible(page.getByRole('main').getByText('0.25000000 BTC'));
      const blocked = page.getByRole('link', { name: /Fixture spending/ });
      await expectLegible(blocked.getByText("Couldn't load"));
      expect(await horizontalOverflow(page)).toBe(0);

      const before = new Map(control.requests);
      control.sources.balances[SPENDING.address] = 'ok';
      control.sources.quote = 'ok';
      await page.getByRole('button', { name: 'Retry missing data' }).click();

      await expect(label).toHaveCount(0);
      await expectLegible(summary(page).getByText('$41,205.00'));
      await expect(page.getByText("Couldn't load")).toHaveCount(0);
      expect(control.requests.get(`balance:${SPENDING.address}`)).toBeGreaterThan(
        before.get(`balance:${SPENDING.address}`) ?? 0
      );
      expect(control.requests.get('quote')).toBeGreaterThan(before.get('quote') ?? 0);
      // The sources that had answered are not asked again.
      expect(control.requests.get(`balance:${VAULT.address}`)).toBe(
        before.get(`balance:${VAULT.address}`)
      );
      expect(control.requests.get('prices')).toBe(before.get('prices'));
      expect(await horizontalOverflow(page)).toBe(0);
    });

    test('with every source down the page says so and Retry has a visible focus ring', async ({
      page,
    }) => {
      await storePortfolio(page, { wallets: [VAULT, SPENDING], stock: true });
      const control = await mockPortfolioSources(page, {
        balances: { [VAULT.address]: 'fail', [SPENDING.address]: 'fail' },
        prices: 'fail',
        quote: 'fail',
      });
      await page.goto('/');

      const label = page.getByRole('status').filter({ hasText: INCOMPLETE });
      await expect(label).toBeVisible({ timeout: 20_000 });
      await expectLegible(label.getByText(INCOMPLETE));
      await expectLegible(summary(page).getByText("Couldn't load prices"));
      await expect(page.getByRole('main').getByText("Couldn't load", { exact: true })).toHaveCount(
        2
      );
      // No invented figure stands in for the missing total.
      await expect(summary(page).getByText(/\$\d/)).toHaveCount(0);
      expect(await horizontalOverflow(page)).toBe(0);

      const retry = page.getByRole('button', { name: 'Retry missing data' });
      await expectLegible(retry);
      await retry.focus();
      const ring = await retry.evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          visible: element.matches(':focus-visible'),
          style: style.outlineStyle,
          width: parseFloat(style.outlineWidth),
        };
      });
      expect(ring).toEqual({ visible: true, style: 'solid', width: 3 });

      control.sources.balances[VAULT.address] = 'ok';
      control.sources.balances[SPENDING.address] = 'ok';
      control.sources.prices = 'ok';
      control.sources.quote = 'ok';
      await page.keyboard.press('Enter');
      await expect(label).toHaveCount(0);
      await expectLegible(summary(page).getByText('$41,205.00'));
    });

    test('demo wallets beside a real one are labelled and kept out of the total', async ({
      page,
    }) => {
      await storePortfolio(page, { wallets: [DEMO_VAULT, VAULT], demoWalletIds: [DEMO_VAULT.id] });
      await mockPortfolioSources(page, { balances: {}, prices: 'ok', quote: 'ok' });
      await page.goto('/');

      const notice = page.getByRole('status').filter({ hasText: 'Synthetic demo portfolio' });
      await expect(notice).toContainText(
        'Demo wallets and holdings are not included in your total.'
      );
      await expectLegible(notice.getByText('Synthetic demo portfolio'));
      // Only the real wallet's 0.25 BTC is counted.
      await expectLegible(summary(page).getByText('$20,000.00'));
      await expectLegible(
        page.getByRole('link', { name: /Demo · Bitcoin Vault/ }).getByText(/BTC$/)
      );
      await expect(page.getByText(INCOMPLETE)).toHaveCount(0);
      expect(await horizontalOverflow(page)).toBe(0);
    });

    test('with nothing tracked, Wallets and Activity say so without scrolling sideways', async ({
      page,
    }) => {
      await mockPortfolioSources(page, { balances: {}, prices: 'ok', quote: 'ok' });
      await page.goto('/wallets');
      await expectLegible(page.getByRole('heading', { level: 1, name: 'Wallets' }));
      await expect(page.getByRole('link', { name: 'Add a wallet' })).toBeVisible();
      expect(await horizontalOverflow(page)).toBe(0);
      await page.goto('/activity');
      await expectLegible(page.getByText('No activity to show'));
      expect(await horizontalOverflow(page)).toBe(0);
    });
  });
}
