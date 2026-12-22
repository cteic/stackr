import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    const appPage = url.hostname === 'localhost' && !url.pathname.startsWith('/api/');
    return appPage ? route.continue() : route.abort();
  });
  await page.routeWebSocket(/^wss?:\/\/(?!localhost(?::|\/))/, (socket) => socket.close());
});

test('loads the optional portfolio panels when a Stacks watch address exists', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Get started' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Collectibles' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Liquidation health' })).toHaveCount(0);

  await page.addInitScript(() => {
    localStorage.setItem(
      'stackr-wallets',
      JSON.stringify({
        version: 1,
        state: {
          wallets: [
            {
              id: '98cb72f0-a59d-4c1d-9c97-5c53ed575f9b',
              label: 'Fixture watch address',
              chain: 'stx',
              address: 'SP000000000000000000002Q6VF78',
              createdAt: '2026-01-01T00:00:00.000Z',
            },
          ],
        },
      })
    );
  });
  await page.reload();
  await expect(page.getByText('Fixture watch address')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('heading', { name: 'Liquidation health' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Collectibles' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Recent activity' })).toBeVisible();
});

test('still renders the allocation panel in the synthetic demo', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Load demo portfolio' })).toBeVisible();
  await expect(async () => {
    await page.getByRole('button', { name: 'Load demo portfolio' }).click({ timeout: 1_000 });
    await expect(page.getByRole('heading', { name: 'Allocation' })).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await expect(page.getByRole('heading', { name: 'Allocation' })).toBeVisible();
});
