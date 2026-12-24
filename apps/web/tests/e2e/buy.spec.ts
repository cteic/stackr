import { expect, test } from '@playwright/test';

// No Swapped keys are set in e2e, so /buy runs its demo checkout. The address
// arrives the way the extension and the native app send it: in the link.
const ETH_ADDRESS = '0x52908400098527886e0f7030069857d2e4169ee7';

test.describe('buy', () => {
  test('a linked address must be chosen, then the demo checkout completes', async ({ page }) => {
    await page.goto(`/buy?asset=ETH_ETHEREUM&address=${ETH_ADDRESS}`);

    await expect(page.getByRole('heading', { name: 'Buy crypto' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'ETH', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await expect(page.getByText('Check it is yours')).toBeVisible();

    const proceed = page.getByRole('button', { name: 'Continue to Swapped' });
    await expect(proceed).toBeDisabled();

    await page.getByRole('radio', { name: /Address from your link/ }).check();
    await proceed.click();

    await expect(page.getByText('No payment is taken and no crypto is sent')).toBeVisible();
    await expect(page.getByText(ETH_ADDRESS)).toBeVisible();
    await expect(page.locator('iframe[title="Buy crypto with Swapped"]')).toHaveCount(0);

    await page.getByRole('button', { name: 'Simulate a payment', exact: true }).click();
    await expect(page.locator('[aria-current="step"]')).toHaveText('order_completed', {
      timeout: 15_000,
    });
  });

  test('Buy is reachable from the More menu', async ({ page }) => {
    // Clear of the xl breakpoint in every engine, so the bar and its More menu show.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/settings');
    await page.getByRole('button', { name: 'More' }).click();
    await page.getByRole('menuitem', { name: 'Buy' }).click();
    await expect(page).toHaveURL(/\/buy$/);
  });
});
