import { expect, test, type Page } from '@playwright/test';

// The demo portfolio is synthetic: its addresses must never be sent to a live
// API, in a URL or in a request body.
const DEMO_ADDRESSES = [
  'bc1qdemo0000000000000000000000000000000001',
  '0xDE00000000000000000000000000000000000001',
  'SP2DEMO00000000000000000000000000000001',
  'Demo111111111111111111111111111111111111111',
].map((address) => address.toLowerCase());

// Navigating to the app's own demo wallet pages is fine. Data requests are
// not: any other origin, or the app's own API proxies.
function isDataRequest(page: Page, requestUrl: string): boolean {
  const url = new URL(requestUrl);
  const appOrigin = new URL(page.url() === 'about:blank' ? requestUrl : page.url()).origin;
  return url.origin !== appOrigin || url.pathname.startsWith('/api/');
}

function recordDemoAddressRequests(page: Page): string[] {
  const leaks: string[] = [];
  page.on('request', (request) => {
    if (!isDataRequest(page, request.url())) return;
    const url = request.url().toLowerCase();
    const body = (request.postData() ?? '').toLowerCase();
    if (DEMO_ADDRESSES.some((address) => url.includes(address) || body.includes(address))) {
      leaks.push(`${request.method()} ${request.url()}`);
    }
  });
  return leaks;
}

async function settle(page: Page) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
}

test('loading the demo portfolio and opening demo wallets sends no demo address to the network', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const leaks = recordDemoAddressRequests(page);

  await page.goto('/');
  await page.getByRole('button', { name: 'Load demo portfolio' }).click();
  await expect(page.getByText('Synthetic demo portfolio')).toBeVisible();
  await settle(page);

  await page
    .getByRole('link', { name: /Demo · Bitcoin Vault/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/wallet\/btc\//, { timeout: 15_000 });
  await settle(page);

  for (const path of [
    '/wallet/eth/0xDE00000000000000000000000000000000000001',
    '/wallet/stx/SP2DEMO00000000000000000000000000000001',
    '/wallet/sol/Demo111111111111111111111111111111111111111',
    '/tx/btc/000000000000000000000000000000000000000000000000000000000000de01',
    '/collectibles',
    '/wallets',
    '/activity',
    '/agent',
    '/labs',
    '/trade',
    '/account',
  ]) {
    await page.goto(path);
    await settle(page);
  }

  expect(leaks).toEqual([]);
});

test('the demo portfolio shows labelled demo collectibles', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Load demo portfolio' }).click();
  await expect(page.getByText('Synthetic demo portfolio')).toBeVisible();

  await page.goto('/collectibles');
  await expect(page.getByText('Demo · Explorer #7')).toBeVisible();
  await expect(
    page.getByText('Demo collectibles are samples. They are not on chain.')
  ).toBeVisible();
  await expect(page.getByText('No collectibles to show')).toHaveCount(0);
});
