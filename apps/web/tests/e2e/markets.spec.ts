import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';

const now = Date.now();
// 24 hourly points, gently rising — enough for the chart to render (needs >= 2).
const mockPrices = Array.from({ length: 24 }, (_, i) => [
  now - (23 - i) * 3_600_000,
  50_000 + i * 100,
]);

// The batched quote the asset rail asks for, in CoinGecko's simple/price shape.
const mockQuotes = {
  bitcoin: { usd: 52_300, usd_24h_change: 1.5 },
  ethereum: { usd: 2_500, usd_24h_change: -2 },
  blockstack: { usd: 0.5, usd_24h_change: 0.4 },
  solana: { usd: 140, usd_24h_change: 3 },
  sui: { usd: 1.2, usd_24h_change: -1 },
};

async function mockCoinGecko(page: Page) {
  await page.route('**/api.coingecko.com/**', (route) =>
    route.fulfill({
      json: route.request().url().includes('/simple/price') ? mockQuotes : { prices: mockPrices },
    })
  );
}

test('markets page is reachable from the nav', async ({ page }) => {
  // Clear of the xl breakpoint in every engine. WebKit counts the styled
  // scrollbar against the media query, so at 1280px it shows the menu button.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  // The first-visit landing also has an "Open markets" link, so name the nav.
  await page.getByRole('banner').getByRole('link', { name: 'Markets', exact: true }).click();
  await expect(page).toHaveURL(/\/market/);
  await expect(page.getByRole('heading', { name: 'Markets' })).toBeVisible();
});

test('renders a price chart for the default asset with range controls', async ({ page }) => {
  await mockCoinGecko(page);
  await page.goto('/market');

  await expect(page.getByRole('button', { name: '24H' })).toBeVisible();
  await expect(page.getByRole('button', { name: '7D' })).toBeVisible();
  await expect(page.getByRole('button', { name: '1Y' })).toBeVisible();

  await expect(page.getByTestId('price-chart').locator('svg')).toBeVisible();
});

test('switching the time range keeps the chart visible', async ({ page }) => {
  await mockCoinGecko(page);
  await page.goto('/market');

  await page.getByRole('button', { name: '30D' }).click();
  await expect(page.getByTestId('price-chart').locator('svg')).toBeVisible();
});

test('does not chart older tokenized ETF prices under the 24-hour label', async ({ page }) => {
  const snapshot = new Date('2026-12-17T12:00:00Z');
  await page.clock.setFixedTime(snapshot);
  await page.routeWebSocket('wss://ws.kraken.com/v2', () => {});
  await mockCoinGecko(page);
  await page.route('**/api.kraken.com/0/public/OHLC**', (route) => {
    const candles = [36, 25, 2].map((hoursAgo, i) => {
      const time = snapshot.getTime() / 1000 - hoursAgo * 3600;
      const price = String(140 + i);
      return [time, price, price, price, price, price, '1', 1];
    });
    return route.fulfill({ json: { error: [], result: { VTxUSD: candles, last: 0 } } });
  });

  await page.goto('/market');
  await page.getByRole('combobox', { name: 'Asset' }).click();
  await page.getByRole('option', { name: 'Vanguard All-World (VTx)' }).click();
  const chart = page.getByTestId('price-chart');
  await expect(chart.locator('svg')).toBeVisible();

  await page.getByRole('button', { name: '24H' }).click();
  await expect(
    chart.getByText('Not enough price history for this range. Try a longer range.')
  ).toBeVisible();
  await expect(chart.locator('svg')).toHaveCount(0);
  await expect(page.getByText('$142.00', { exact: true })).toBeVisible();
  await expect(page.getByText(/^[+−-]?0\.00%$/)).toHaveCount(0);

  await page.getByRole('button', { name: '7D' }).click();
  await expect(chart.locator('svg')).toBeVisible();
});

test('shows the order book and depth chart alongside the price chart', async ({ page }) => {
  await mockCoinGecko(page);
  await page.goto('/market');

  // Live is the default; switch to mock so the book renders without any
  // network, for the default BTC pair.
  await page.getByRole('button', { name: 'Live' }).click();
  await expect(page.getByText('Order Book · BTC/USD')).toBeVisible();
  await expect(page.getByText('Depth Chart ·')).toBeVisible();
});

test('fills a desktop window without scrolling the page, the candle chart taking most of it', async ({
  page,
}) => {
  await mockCoinGecko(page);
  await mockKrakenOhlc(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/market');
  await page.getByRole('button', { name: 'Live' }).click();
  await expect(page.getByText('Order Book · BTC/USD')).toBeVisible();
  await expect(page.getByTestId('candle-chart').locator('svg').first()).toBeVisible();

  const scroll = await page.evaluate(() => ({
    vertical: document.documentElement.scrollHeight - document.documentElement.clientHeight,
    horizontal: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }));
  expect(scroll).toEqual({ vertical: 0, horizontal: 0 });

  const panel = await page.locator('[data-module="candles"]').boundingBox();
  if (!panel) throw new Error('chart panel has no layout box');
  expect(panel.width).toBeGreaterThan(1440 * 0.55);
  // The candle module takes all three rows the window is split into.
  expect(panel.height).toBeGreaterThan(900 * 0.7);
});

test('stacks a slim order book over the depth chart to the right of the candles', async ({
  page,
}) => {
  await mockCoinGecko(page);
  await mockKrakenOhlc(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/market');
  await page.getByRole('button', { name: 'Live' }).click();
  await expect(page.getByText('Order Book · BTC/USD')).toBeVisible();

  const candles = await page.locator('[data-module="candles"]').boundingBox();
  const book = await page.locator('[data-module="book"]').boundingBox();
  const depth = await page.locator('[data-module="depth"]').boundingBox();
  if (!candles || !book || !depth) throw new Error('a module has no layout box');

  // The side column is 20rem wide whatever the window width.
  expect(book.width).toBeCloseTo(320, 0);
  expect(depth.width).toBeCloseTo(320, 0);
  expect(book.x).toBeGreaterThanOrEqual(candles.x + candles.width);
  expect(depth.x).toBeCloseTo(book.x, 0);
  expect(depth.y).toBeGreaterThanOrEqual(book.y + book.height);
  // Together they are as tall as the chart beside them, and reach the window's right edge.
  expect(depth.y + depth.height).toBeCloseTo(candles.y + candles.height, 0);
  expect(book.x + book.width).toBeGreaterThan(1920 - 16);
});

test('the candle chart grows with the window and the side column stays slim', async ({ page }) => {
  await mockCoinGecko(page);
  await mockKrakenOhlc(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/market');
  const chart = page.locator('.candle-chart');
  await expect(chart.locator('svg').first()).toBeVisible();
  const small = await chart.boundingBox();

  await page.setViewportSize({ width: 2400, height: 1300 });
  await expect
    .poll(async () => (await chart.boundingBox())?.height ?? 0)
    .toBeGreaterThan((small?.height ?? 0) + 300);
  const large = await chart.boundingBox();
  expect(large?.width ?? 0).toBeGreaterThan((small?.width ?? 0) + 800);
  expect((await page.locator('[data-module="book"]').boundingBox())?.width).toBeCloseTo(320, 0);
});

test('uses the full window width below the desktop breakpoint too', async ({ page }) => {
  await mockCoinGecko(page);
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.goto('/market');
  // Measured against the page, not the viewport: WebKit takes its scrollbar out of the width.
  const pageWidth = await page.evaluate(() => document.documentElement.clientWidth);
  const main = await page.locator('main[data-market-terminal]').boundingBox();
  expect(main?.width).toBeCloseTo(pageWidth, 0);
  const price = await page.locator('[data-module="price"]').boundingBox();
  expect(price?.width ?? 0).toBeGreaterThan(pageWidth - 48);
});

test('picks an asset from the list beside the chart', async ({ page }) => {
  await mockCoinGecko(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/market');

  const list = page.getByRole('region', { name: 'Crypto' });
  const bitcoin = list.getByRole('button', { name: /Bitcoin \(BTC\)/ });
  await expect(bitcoin).toContainText('$52,300.00');
  await expect(bitcoin).toContainText('+1.50%');
  await list.getByRole('button', { name: /Ethereum \(ETH\)/ }).click();
  await expect(page.getByRole('combobox', { name: 'Asset' })).toHaveText('Ethereum (ETH)');
  await expect(list.getByRole('button', { name: /Ethereum \(ETH\)/ })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
});

test('reorders modules from the keyboard and keeps the order after a reload', async ({ page }) => {
  await mockCoinGecko(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/market');
  const modules = page.locator('[data-module]');
  await expect(modules.first()).toHaveAttribute('data-module', 'candles');

  // On a desktop a chart moves among the charts, so the next chart takes the
  // hero's place and the book and depth chart stay in the side column.
  const candles = page.locator('[data-module="candles"]');
  const candlesBefore = await candles.boundingBox();
  expect(candlesBefore).not.toBeNull();
  const later = page.getByRole('button', { name: 'Move Heikin Ashi later' });
  await later.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'moved' })).toHaveText(
    'Heikin Ashi moved to position 2 of 3 among the charts'
  );
  const moved = ['price', 'book', 'depth', 'candles', 'stock-to-flow'];
  await expect
    .poll(() => modules.evaluateAll((all) => all.map((m) => m.getAttribute('data-module'))))
    .toEqual(moved);
  await expect
    .poll(async () => {
      const box = await candles.boundingBox();
      return box !== null && candlesBefore !== null && box.y > candlesBefore.y + 1;
    })
    .toBe(true);

  // Focus stays on the pressed button, though its module moved in the page.
  await expect(later).toBeFocused();

  // Back to the top: "earlier" turns disabled, so focus goes to "later".
  await page.keyboard.press('Shift+Tab');
  const earlier = page.getByRole('button', { name: 'Move Heikin Ashi earlier' });
  await expect(earlier).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(modules.first()).toHaveAttribute('data-module', 'candles');
  await expect(earlier).toBeDisabled();
  await expect(later).toBeFocused();

  // A module moving earlier, past the one before it, keeps focus too.
  const flowEarlier = page.getByRole('button', { name: 'Move Stock-to-Flow earlier' });
  await flowEarlier.focus();
  await page.keyboard.press('Enter');
  await expect(modules.nth(3)).toHaveAttribute('data-module', 'stock-to-flow');
  await expect(flowEarlier).toBeFocused();

  // Back to the saved order from the first move, then reload.
  await page.getByRole('button', { name: 'Reset layout' }).click();
  await later.focus();
  await page.keyboard.press('Enter');
  await expect(later).toBeFocused();
  await page.reload();
  await expect
    .poll(() => modules.evaluateAll((all) => all.map((m) => m.getAttribute('data-module'))))
    .toEqual(moved);

  await page.getByRole('button', { name: 'Reset layout' }).click();
  await expect(modules.first()).toHaveAttribute('data-module', 'candles');

  // The book moves inside the side column: the depth chart takes the top.
  const book = page.locator('[data-module="book"]');
  const depth = page.locator('[data-module="depth"]');
  const bookBefore = await book.boundingBox();
  expect(bookBefore).not.toBeNull();
  await expect(page.getByRole('button', { name: 'Move Order book earlier' })).toBeDisabled();
  await page.getByRole('button', { name: 'Move Order book later' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'moved' })).toHaveText(
    'Order book moved to position 2 of 2 in the side column'
  );
  await expect
    .poll(async () => {
      const box = await book.boundingBox();
      return box !== null && bookBefore !== null && Math.abs(box.y - bookBefore.y) > 1;
    })
    .toBe(true);
  const bookAfter = await book.boundingBox();
  const depthAfter = await depth.boundingBox();
  expect(bookAfter?.x).toBeCloseTo(bookBefore?.x ?? 0, 0);
  expect(bookAfter && depthAfter && bookAfter.y >= depthAfter.y + depthAfter.height).toBe(true);

  await page.getByRole('button', { name: 'Reset layout' }).click();
  await expect.poll(async () => (await book.boundingBox())?.y).toBe(bookBefore?.y);
});

test('keeps every module and the footer reachable in a short desktop window', async ({ page }) => {
  await mockCoinGecko(page);
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto('/market');
  await page.getByRole('button', { name: 'Live' }).click();
  const grid = page.getByTestId('market-terminal');
  const modules = page.locator('[data-module]');
  await expect(modules).toHaveCount(5);

  const edges: ScrollLogicalPosition[] = ['start', 'end'];
  for (const panel of await modules.all()) {
    // Each edge of each module can be scrolled into the window, inside the grid.
    for (const block of edges) {
      const fits = await panel.evaluate((element, edge) => {
        element.scrollIntoView({ block: edge });
        const box = element.getBoundingClientRect();
        const area = element.closest('[data-testid="market-terminal"]')?.getBoundingClientRect();
        if (!area) return false;
        const shown = edge === 'start' ? box.top : box.bottom;
        return (
          shown >= Math.max(0, area.top) - 1 && shown <= Math.min(innerHeight, area.bottom) + 1
        );
      }, block);
      expect(fits, `${String(await panel.getAttribute('data-module'))} ${block}`).toBe(true);
    }
  }
  await expect(grid).toBeVisible();

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(page.getByRole('contentinfo')).toBeInViewport();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    )
  ).toBe(0);
});

test('stacks the panels on a phone without sideways scroll', async ({ page }) => {
  await mockCoinGecko(page);
  await mockKrakenOhlc(page);
  await page.route('**/api/btc-history', (route) => route.fulfill({ json: mockBtcHistory }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/market');
  await page.getByRole('button', { name: 'Live' }).click();
  await expect(page.getByText('Order Book · BTC/USD')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Assets' })).toBeHidden();

  // Every module bitcoin supports is on the phone, one under the other.
  const modules = page.locator('[data-module]');
  await expect
    .poll(() => modules.evaluateAll((all) => all.map((m) => m.getAttribute('data-module'))))
    .toEqual(['candles', 'book', 'depth', 'price', 'stock-to-flow']);
  const boxes = await modules.evaluateAll((all) =>
    all.map((m) => {
      const box = m.getBoundingClientRect();
      return { top: box.top + window.scrollY, bottom: box.bottom + window.scrollY };
    })
  );
  for (let index = 1; index < boxes.length; index++) {
    const previous = boxes[index - 1];
    const current = boxes[index];
    expect(previous && current && current.top >= previous.bottom - 1, `module ${index}`).toBe(true);
  }

  // The lazy modules load their charts once scrolled to.
  await page.getByRole('region', { name: 'Heikin Ashi' }).scrollIntoViewIfNeeded();
  await expect(page.getByTestId('candle-chart').locator('svg').first()).toBeVisible();
  await page.getByRole('region', { name: 'Stock-to-Flow' }).scrollIntoViewIfNeeded();
  await expect(
    page.getByTestId('stock-to-flow-chart').getByRole('img', { name: /stock-to-flow model/ })
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    )
  ).toBe(0);
});

test('moves a module past any other on a phone, where the modules share one column', async ({
  page,
}) => {
  await mockCoinGecko(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/market');
  const modules = page.locator('[data-module]');
  await expect(modules.first()).toHaveAttribute('data-module', 'candles');

  // On a desktop the book is first in the side column and cannot move earlier.
  const earlier = page.getByRole('button', { name: 'Move Order book earlier' });
  await expect(earlier).toBeEnabled();
  await earlier.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'moved' })).toHaveText(
    'Order book moved to position 1 of 5'
  );
  await expect(modules.first()).toHaveAttribute('data-module', 'book');
  const book = await modules.nth(0).boundingBox();
  const candles = await modules.nth(1).boundingBox();
  expect(book && candles && candles.y >= book.y + book.height - 1).toBe(true);
});

test('legacy /charts route redirects to the combined markets page', async ({ page }) => {
  await mockCoinGecko(page);
  await page.goto('/charts');

  await expect(page).toHaveURL(/\/market/);
  await expect(page.getByRole('heading', { name: 'Markets' })).toBeVisible();
});

test('toggles price indicators on a narrow screen without overflowing', async ({ page }) => {
  await mockCoinGecko(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/market');

  const controls = page.getByRole('group', { name: 'Chart indicators' });
  const chart = page.getByTestId('price-chart');
  for (const name of ['Bollinger Bands', 'EMA 20', 'RSI 14']) {
    const button = controls.getByRole('button', { name });
    const indicator = chart.getByRole('img', { name });
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await button.click();
    await expect(indicator).toBeVisible();
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    )
  ).toBe(0);

  await controls.getByRole('button', { name: 'Bollinger Bands' }).click();
  await expect(chart.getByRole('img', { name: 'Bollinger Bands' })).toHaveCount(0);
  await expect(chart.getByRole('img', { name: 'RSI 14' })).toBeVisible();
});

test('keeps the depth scale steady as nearby book levels change', async ({ page }) => {
  await mockCoinGecko(page);
  const feed: { book?: WebSocketRoute } = {};
  await page.routeWebSocket('wss://ws.kraken.com/v2', (socket) => {
    socket.onMessage((message) => {
      if (typeof message !== 'string' || !message.includes('"channel":"book"')) return;
      feed.book = socket;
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
  await page.goto('/market');

  const depth = page.getByRole('region', { name: /Depth Chart/ }).getByTestId('depth-chart');
  const midpoint = depth.locator('line');
  await expect(midpoint).toHaveAttribute('x1', /[0-9]/);
  await expect
    .poll(() =>
      depth.locator('svg').evaluate((svg) => {
        const width = svg.parentElement?.clientWidth;
        return width !== undefined && Math.abs(Number(svg.getAttribute('width')) - width) < 1;
      })
    )
    .toBe(true);
  const before = await midpoint.getAttribute('x1');
  const original = depth.locator('path').first();
  const originalPath = await original.getAttribute('d');
  if (!feed.book || before === null || originalPath === null)
    throw new Error('Expected the live depth snapshot');
  feed.book.send(
    JSON.stringify({
      channel: 'book',
      type: 'update',
      data: [
        {
          bids: [{ price: 49_990, qty: 1.8 }],
          asks: [
            { price: 50_200, qty: 0 },
            { price: 50_204, qty: 1 },
          ],
        },
      ],
    })
  );

  await expect(page.getByText('$50,204.00', { exact: true })).toBeVisible();
  await expect(original).not.toHaveAttribute('d', originalPath);
  await expect(midpoint).toHaveAttribute('x1', before);
});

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

async function mockKrakenOhlc(page: Page) {
  await page.route('**/api.kraken.com/0/public/OHLC**', (route) =>
    route.fulfill({ json: { error: [], result: { XXBTZUSD: mockKrakenRows, last: 0 } } })
  );
}

// Weekly points from 2015, rising, in the shape /api/btc-history returns.
const mockBtcHistory = Array.from({ length: 500 }, (_, i) => ({
  timestamp: Date.UTC(2015, 0, 1) + i * 7 * 86_400_000,
  price: 250 * 1.012 ** i,
}));

test('shows Heikin Ashi candles with the preset studies and zoom controls', async ({ page }) => {
  await mockCoinGecko(page);
  await mockKrakenOhlc(page);
  await page.goto('/market');

  // Every view is its own module now: the candles load when scrolled to.
  const candles = page.getByRole('region', { name: 'Heikin Ashi' });
  await candles.scrollIntoViewIfNeeded();
  const chart = page.getByTestId('candle-chart');
  await expect(chart.locator('svg')).toBeVisible();
  for (const pane of ['volume', 'awesome', 'rsi']) {
    await expect(chart.locator(`[data-pane="${pane}"]`)).toBeVisible();
  }
  await expect(chart.locator('[data-layer="bollinger"]')).toBeVisible();
  const candleCount = await chart.locator('[data-layer="candles"] rect').count();
  await chart.getByRole('button', { name: 'Zoom out' }).click();
  await expect
    .poll(() => chart.locator('[data-layer="candles"] rect').count())
    .toBeGreaterThan(candleCount);
  await expect(chart.getByText('Candles are quoted in USD.')).toBeVisible();
  // The price-line controls belong to the price module.
  await expect(candles.getByRole('group', { name: 'Chart indicators' })).toHaveCount(0);
  await expect(candles.getByRole('button', { name: '24H' })).toHaveCount(0);

  await chart.getByRole('button', { name: '4H' }).click();
  await expect(chart.locator('svg')).toBeVisible();
});

test('shows the stock-to-flow chart for bitcoin with its not-a-forecast note', async ({ page }) => {
  await mockCoinGecko(page);
  await page.route('**/api/btc-history', (route) => route.fulfill({ json: mockBtcHistory }));
  await page.goto('/market');

  await page.getByRole('region', { name: 'Stock-to-Flow' }).scrollIntoViewIfNeeded();

  const chart = page.getByTestId('stock-to-flow-chart');
  await expect(chart.getByRole('img', { name: /stock-to-flow model/ })).toBeVisible();
  await expect(chart.locator('[data-series="model"]')).toBeVisible();
  await expect(chart.getByRole('note')).toContainText('It is not a forecast');
});

test('overlays three USD histories and keeps the model visible on mobile', async ({ page }) => {
  const history = Array.from({ length: 400 }, (_, i) => ({
    timestamp: Date.UTC(2025, 0, 1 + i),
    price: 65_000 + i,
  }));
  await page.route('**/api.coingecko.com/**', (route) => {
    const url = route.request().url();
    let base = 2;
    if (url.includes('ethereum')) base = 2500;
    if (url.includes('solana')) base = 140;
    return route.fulfill({
      json: { prices: history.slice(-365).map(({ timestamp }, i) => [timestamp, base + i / 100]) },
    });
  });
  await page.route('**/api/btc-history', (route) => route.fulfill({ json: history }));
  await page.goto('/stock-to-flow');
  await page.setViewportSize({ width: 375, height: 812 });
  // The BTC price and the model are drawn, so the page is live before the clicks.
  await expect(page.locator('[data-series]')).toHaveCount(2);
  for (const name of ['STX', 'ETH', 'SOL'])
    await page.getByRole('button', { name, exact: true }).click();
  await expect(page.locator('[data-series]')).toHaveCount(5);
  const chart = page.getByRole('region', { name: 'Scroll price chart' });
  for (const name of ['BTC', 'S/F', 'STX', 'ETH', 'SOL'])
    await expect(chart.getByText(name, { exact: true })).toBeVisible();
  await expect(page.getByText(/4 Feb 2025 – 4 Feb 2026/)).toBeVisible();
  await page.getByRole('button', { name: '90D', exact: true }).click();
  await expect(page.getByText(/6 Nov 2025 – 4 Feb 2026/)).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    )
  ).toBe(0);
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(page.locator('[data-series]')).toHaveCount(2);
  await expect(page.getByText(/1 Jan 2025 – 4 Feb 2026/)).toBeVisible();
  await expect(chart.getByText('ETH', { exact: true })).toHaveCount(0);
});
