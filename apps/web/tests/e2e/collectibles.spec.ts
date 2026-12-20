import { expect, test, type Page } from '@playwright/test';

const BTC_ADDRESS = 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr';

async function seedBtcWallet(page: Page, address: string) {
  await page.addInitScript((btcAddress) => {
    const wallet = {
      id: '6f1c1b1e-3c1d-4f0a-9b1e-2a7d5c9e8f10',
      chain: 'btc',
      address: btcAddress,
      label: 'Ordinals',
      createdAt: '2026-12-16T00:00:00.000Z',
    };
    localStorage.setItem(
      'stackr-wallets',
      JSON.stringify({ state: { wallets: [wallet] }, version: 1 })
    );
  }, address);
}

test('collectibles page is reachable from the nav', async ({ page, browserName }) => {
  test.skip(
    browserName === 'webkit',
    'CTE-364: WebKit narrows the xl media query by the styled scrollbar, so the full nav is hidden at 1280px.'
  );
  await page.goto('/');
  await page.getByRole('link', { name: 'Collectibles' }).click();
  await expect(page).toHaveURL(/\/collectibles/, { timeout: 15_000 });
  await expect(page.getByRole('heading', { name: 'Collectibles' })).toBeVisible();
});

test('shows an empty state with no wallet to read collectibles for', async ({ page }) => {
  // Fresh context has no persisted wallets, so no NFT adapter has an address to
  // read; the page should guide the user to add one rather than render a grid.
  await page.goto('/collectibles');

  await expect(page.getByText('No collectibles to show')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Add a wallet' })).toBeVisible();
});

/** A tenth of a second of silence, so the browser has a real file to decode. */
function silentWav(): Buffer {
  const samples = 800;
  const wav = Buffer.alloc(44 + samples, 128);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + samples, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(8000, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples, 40);
  return wav;
}

test('plays an audio inscription held by a Bitcoin wallet', async ({ page, browserName }) => {
  test.skip(
    browserName === 'webkit',
    'CTE-364: page.route mocks do not reach this request in WebKit.'
  );
  const contentUrl = 'https://content.example/song';
  await page.route(`**/api/ordinals/${BTC_ADDRESS}*`, (route) =>
    route.fulfill({
      json: { items: [{ id: 'song', number: 1234, contentType: 'audio/wav', contentUrl }] },
    })
  );
  await page.route(contentUrl, (route) =>
    route.fulfill({ contentType: 'audio/wav', body: silentWav() })
  );
  await seedBtcWallet(page, BTC_ADDRESS);

  await page.goto('/collectibles');
  await page.getByRole('button', { name: 'View Inscription 1234' }).click();

  // Fails when the page's security policy blocks media from other hosts.
  const player = page.getByRole('dialog', { name: 'Inscription 1234' }).locator('audio');
  await expect
    .poll(() => player.evaluate((audio: HTMLAudioElement) => audio.duration))
    .toBeCloseTo(0.1, 1);
});

test('renders text and HTML inscriptions safely in card and modal', async ({ page }) => {
  const textId = `${'b'.repeat(64)}i0`;
  const htmlId = `${'c'.repeat(64)}i0`;
  const htmlUrl = `https://ordinals.com/content/${htmlId}`;

  await page.route(`**/api/ordinals/${BTC_ADDRESS}*`, (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: textId,
            number: 5000,
            contentType: 'application/json',
            contentUrl: `https://content.example/${textId}`,
          },
          {
            id: htmlId,
            number: 5001,
            contentType: 'text/html',
            contentUrl: htmlUrl,
          },
        ],
      },
    })
  );
  await page.route(`**/api/ordinals/content/${textId}`, (route) =>
    route.fulfill({
      json: {
        text: '{"p":"brc-20","tick":"ordi"}',
        truncated: false,
        contentType: 'application/json',
      },
    })
  );
  await page.route(htmlUrl, (route) =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><html><body><p id="art">Ordinal HTML</p><script>document.getElementById("art").textContent="SCRIPT RAN";</script></body></html>',
    })
  );
  await seedBtcWallet(page, BTC_ADDRESS);

  await page.goto('/collectibles');

  await expect(page.getByText(/"tick": "ordi"/)).toBeVisible();
  await page.getByRole('button', { name: 'View Inscription 5000' }).click();
  const textDialog = page.getByRole('dialog', { name: 'Inscription 5000' });
  await expect(textDialog.getByText(/"p": "brc-20"/)).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'View Inscription 5001' }).click();
  const htmlDialog = page.getByRole('dialog', { name: 'Inscription 5001' });
  const frame = htmlDialog.locator('iframe');
  await expect(frame).toHaveAttribute('sandbox', '');
  await expect(frame).toHaveAttribute('src', htmlUrl);
  await expect(htmlDialog.frameLocator('iframe').locator('#art')).toHaveText('Ordinal HTML');
});

test('distinguishes unavailable Bitcoin Ordinals from an empty collection', async ({ page }) => {
  const imageId = `${'d'.repeat(64)}i0`;
  await page.route(`**/api/ordinals/${BTC_ADDRESS}*`, (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: imageId,
            number: 777,
            name: 'Dashboard Ordinal #777',
            contentType: 'image/png',
            contentUrl: `https://content.example/${imageId}`,
          },
        ],
      },
    })
  );
  await seedBtcWallet(page, BTC_ADDRESS);

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Collectibles' })).toBeVisible();
  await expect(page.getByText('Dashboard Ordinal #777')).toBeVisible();

  await page.unroute(`**/api/ordinals/${BTC_ADDRESS}*`);
  await page.route(`**/api/ordinals/${BTC_ADDRESS}*`, (route) =>
    route.fulfill({ json: { items: [], configured: false } })
  );

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Collectibles' })).toBeVisible();
  await expect(
    page.getByText('Bitcoin Ordinals are not shown: no indexer is configured.')
  ).toBeVisible();
  // Scoped to main: Next.js renders an empty route announcer with role="alert" outside it.
  await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
});
