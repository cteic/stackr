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

declare global {
  interface Window {
    stackrPeakOverflow?: number;
  }
}

/**
 * Records the widest the page gets past the window, measured after every DOM
 * change from the first one. A chart that draws at a default width and then
 * shrinks to its container overflows for less than a frame, so one reading
 * taken at the end sees it only now and then.
 */
async function trackPeakOverflow(page: Page) {
  await page.addInitScript(() => {
    window.stackrPeakOverflow = 0;
    const observer = new MutationObserver(() => {
      const root = document.documentElement;
      const overflow = root.scrollWidth - root.clientWidth;
      if (overflow > (window.stackrPeakOverflow ?? 0)) window.stackrPeakOverflow = overflow;
    });
    observer.observe(document, { subtree: true, childList: true, attributes: true });
  });
}

async function peakOverflow(page: Page): Promise<number | undefined> {
  return page.evaluate(() => window.stackrPeakOverflow);
}

// 200 daily Kraken rows: [timeSec, open, high, low, close, vwap, volume, count].
const mockKrakenRows = Array.from({ length: 200 }, (_, i) => {
  const mid = 60_000 + 4_000 * Math.sin(i / 9);
  const time = Math.floor(now / 1000) - (199 - i) * 86_400;
  return [
    time,
    String(mid - 150),
    String(mid + 400),
    String(mid - 400),
    String(mid + 150),
    String(mid),
    '12.5',
    100,
  ];
});

/** Answers the live book and the candle history, so both charts always draw. */
async function mockKraken(page: Page) {
  await page.routeWebSocket('wss://ws.kraken.com/v2', (socket) => {
    socket.onMessage((message) => {
      if (typeof message !== 'string' || !message.includes('"channel":"book"')) return;
      socket.send(
        JSON.stringify({
          channel: 'book',
          type: 'snapshot',
          data: [
            {
              bids: [
                { price: 49_800, qty: 1 },
                { price: 49_990, qty: 2 },
              ],
              asks: [
                { price: 50_010, qty: 2 },
                { price: 50_200, qty: 1 },
              ],
            },
          ],
        })
      );
    });
  });
  await page.route('**/api.kraken.com/0/public/OHLC**', (route) =>
    route.fulfill({ json: { error: [], result: { XXBTZUSD: mockKrakenRows, last: 0 } } })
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
    await mockKraken(page);
    await trackPeakOverflow(page);
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/market');
    await page.getByRole('button', { name: 'Live' }).click();
    await expect(page.getByText('Depth Chart ·')).toBeVisible();
    await expect(page.getByTestId('depth-chart').locator('svg')).toBeVisible();
    await page.getByRole('region', { name: 'Heikin Ashi' }).scrollIntoViewIfNeeded();
    await expect(page.getByTestId('candle-chart').locator('svg')).toBeVisible();
    expect(await horizontalOverflow(page)).toBe(0);
    expect(await peakOverflow(page)).toBe(0);
  });
}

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
