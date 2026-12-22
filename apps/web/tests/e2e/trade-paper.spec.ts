import { expect, test } from '@playwright/test';

const MOCK_MARKETS_RESPONSE = [
  {
    universe: [
      { name: 'BTC', szDecimals: 5, maxLeverage: 50 },
      { name: 'ETH', szDecimals: 4, maxLeverage: 50 },
      { name: 'SOL', szDecimals: 2, maxLeverage: 20 },
    ],
  },
  [
    {
      funding: '0.0000125',
      openInterest: '12000',
      prevDayPx: '98000',
      dayNtlVlm: '1500000000',
      markPx: '100000',
      midPx: '100000',
    },
    {
      funding: '0.00001',
      openInterest: '80000',
      prevDayPx: '3400',
      dayNtlVlm: '800000000',
      markPx: '3500',
      midPx: '3500',
    },
    {
      funding: '0.00001',
      openInterest: '500000',
      prevDayPx: '190',
      dayNtlVlm: '400000000',
      markPx: '200',
      midPx: '200',
    },
  ],
];

const MOCK_CANDLES = [
  { t: 1700000000000, o: '99000', h: '100500', l: '98800', c: '100000', v: '1200' },
  { t: 1700003600000, o: '100000', h: '101000', l: '99500', c: '100000', v: '950' },
];

const MOCK_L2_BOOK = {
  coin: 'BTC',
  time: 1700003600000,
  levels: [
    [
      { px: '99500', sz: '1.25', n: 4 },
      { px: '99000', sz: '2.50', n: 7 },
    ],
    [
      { px: '100500', sz: '1.10', n: 3 },
      { px: '101000', sz: '2.00', n: 5 },
    ],
  ],
};

test('Hyperliquid $100k paper trading demo executes market, limit cancel, close, and reset flows', async ({
  page,
}) => {
  await page.route('https://api.hyperliquid.xyz/info', async (route) => {
    const rawBody = route.request().postData() ?? '{}';
    const parsed: unknown = JSON.parse(rawBody);
    const reqType =
      typeof parsed === 'object' && parsed !== null && 'type' in parsed ? parsed.type : '';

    if (reqType === 'metaAndAssetCtxs') {
      await route.fulfill({ json: MOCK_MARKETS_RESPONSE });
      return;
    }
    if (reqType === 'candleSnapshot') {
      await route.fulfill({ json: MOCK_CANDLES });
      return;
    }
    if (reqType === 'l2Book') {
      await route.fulfill({ json: MOCK_L2_BOOK });
      return;
    }
    await route.fulfill({ json: [] });
  });

  await page.goto('/trade');
  await expect(page.getByRole('heading', { name: 'Hyperliquid Perps' })).toBeVisible({
    timeout: 15_000,
  });

  // Starts in Paper Demo mode with $100,000.00 synthetic equity.
  const paperPanel = page.getByRole('region', { name: 'Paper trading portfolio' });
  await expect(paperPanel).toBeVisible();
  await expect(page.getByTestId('paper-equity')).toHaveText('$100,000.00');

  // No live signer controls in paper mode: nothing here can reach a wallet.
  await expect(page.getByText('Simulated: no real funds')).toBeVisible();
  await expect(
    page.getByRole('button', {
      name: /Connect EVM Wallet|Sign & Submit|Approve Optional Builder Fee/i,
    })
  ).toHaveCount(0);
  await expect(page.getByLabel('Hyperliquid EVM account address')).toHaveCount(0);

  // 1. Place a Market Long BTC order at 5x leverage.
  await page.getByRole('button', { name: 'Submit Paper Long (market)' }).click();
  await expect(page.getByText(/^Buy filled: .* \(paper\)$/)).toBeVisible();
  await expect(page.getByText('Open Paper Positions (1)')).toBeVisible();
  await expect(page.getByText('BTC-PERP (5x)')).toBeVisible();

  // 2. Click a bid row in the L2 book to switch to Limit at $99,500 and rest an order.
  await page.getByTitle('Fill limit price 99500').click();
  await expect(page.getByLabel('Limit Price (USD)')).toHaveValue('99500');
  await page.getByRole('button', { name: 'Submit Paper Long (limit)' }).click();
  await expect(page.getByText('Open Paper Orders (1)')).toBeVisible();

  // 3. Cancel the resting paper order in 1 click.
  await paperPanel.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('Open Paper Orders (0)')).toBeVisible();

  // 4. Close the open paper position in 1 click and verify the closing fill row is recorded.
  await paperPanel.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByText('Open Paper Positions (0)')).toBeVisible();
  await expect(page.getByText('Recent Paper Fills (2)')).toBeVisible();
  await expect(page.getByRole('row', { name: /BTC-PERP close sell/i })).toBeVisible();

  // 5. Reset the synthetic account back to $100,000.00 and verify fill history is cleared.
  await page.getByRole('button', { name: 'Reset $100k Demo' }).click();
  await expect(page.getByTestId('paper-equity')).toHaveText('$100,000.00');
  await expect(page.getByText(/Recent Paper Fills/)).toBeHidden();

  // 6. Verify strict limit price validation rejects invalid input instead of falling back to markPx.
  await page.getByRole('button', { name: 'Limit', exact: true }).click();
  await page.getByLabel('Limit Price (USD)').fill('0');
  await expect(page.getByLabel('Limit Price (USD)')).toHaveValue('0');
  await expect(
    page.getByText('Enter a valid positive limit price, or leave blank to use mark price.', {
      exact: true,
    })
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit Paper Long (limit)' })).toBeDisabled();
});

test('Hyperliquid paper demo persists state across reload and supports mode switching', async ({
  page,
}) => {
  await page.route('https://api.hyperliquid.xyz/info', async (route) => {
    const rawBody = route.request().postData() ?? '{}';
    const parsed: unknown = JSON.parse(rawBody);
    const reqType =
      typeof parsed === 'object' && parsed !== null && 'type' in parsed ? parsed.type : '';

    if (reqType === 'metaAndAssetCtxs') {
      await route.fulfill({ json: MOCK_MARKETS_RESPONSE });
      return;
    }
    if (reqType === 'candleSnapshot') {
      await route.fulfill({ json: MOCK_CANDLES });
      return;
    }
    if (reqType === 'l2Book') {
      await route.fulfill({ json: MOCK_L2_BOOK });
      return;
    }
    await route.fulfill({ json: [] });
  });

  await page.goto('/trade');
  await expect(page.getByTestId('paper-equity')).toHaveText('$100,000.00', { timeout: 15_000 });

  // Open a Short limit order via L2 ask row click.
  await page.getByRole('button', { name: 'Short / Sell' }).click();
  await page.getByTitle('Fill limit price 100500').click();
  await expect(page.getByLabel('Limit Price (USD)')).toHaveValue('100500');
  await page.getByRole('button', { name: 'Submit Paper Short (limit)' }).click();
  await expect(page.getByText('Open Paper Orders (1)')).toBeVisible();

  // Reload the page and confirm the exact resting paper order survives via localStorage.
  await page.reload();
  await expect(page.getByText('Open Paper Orders (1)')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('row', { name: /BTC-PERP sell \$100,500\.00/i })).toBeVisible();

  // Switch to Testnet mode and verify EIP-712 wallet prompt appears while paper portfolio hides.
  await page.getByRole('button', { name: 'Testnet', exact: true }).click();
  await expect(page.getByText('Order Ticket (EIP-712 Preview)')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Connect EVM Wallet to Sign' })).toBeVisible();
  await expect(page.getByText('Paper Trading Portfolio')).toBeHidden();

  // Switch back to Paper Demo and confirm the resting order is still tracked.
  await page.getByRole('button', { name: 'Paper Demo', exact: true }).click();
  await expect(page.getByText('Open Paper Orders (1)')).toBeVisible();
  await expect(page.getByRole('row', { name: /BTC-PERP sell \$100,500\.00/i })).toBeVisible();
});

const MANY_CANDLES = Array.from({ length: 120 }, (_, i) => {
  const mid = 100_000 + 1_500 * Math.sin(i / 8);
  return {
    t: 1700000000000 + i * 3_600_000,
    o: String(mid - 100),
    h: String(mid + 300),
    l: String(mid - 300),
    c: String(mid + 100),
    v: String(900 + i),
  };
});

test('paper tables and the candle legend stay readable at 375px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.route('https://api.hyperliquid.xyz/info', async (route) => {
    const rawBody = route.request().postData() ?? '{}';
    const parsed: unknown = JSON.parse(rawBody);
    const reqType =
      typeof parsed === 'object' && parsed !== null && 'type' in parsed ? parsed.type : '';

    if (reqType === 'metaAndAssetCtxs') {
      await route.fulfill({ json: MOCK_MARKETS_RESPONSE });
      return;
    }
    if (reqType === 'candleSnapshot') {
      await route.fulfill({ json: MANY_CANDLES });
      return;
    }
    if (reqType === 'l2Book') {
      await route.fulfill({ json: MOCK_L2_BOOK });
      return;
    }
    await route.fulfill({ json: [] });
  });

  await page.goto('/trade');
  await expect(page.getByTestId('paper-equity')).toHaveText('$100,000.00', { timeout: 15_000 });

  // The legend keeps its title but drops the OHLC readout, so it cannot run into the axis.
  const legend = page.locator('.candle-chart [data-layer="legend"] text').first();
  await expect(legend.locator(':scope > tspan').first()).toBeVisible();
  await expect(legend.locator(':scope > tspan').nth(1)).toBeHidden();

  // The band legend stops short of the price axis, and the time axis shows
  // fewer labels with no day repeated.
  const chart = page.locator('.candle-chart').first();
  const legendRows = chart.locator('[data-layer="legend"] text');
  await expect(legendRows).toHaveCount(3);
  await expect(legendRows.nth(1)).toBeHidden();
  const bandLegend = legendRows.last();
  await expect(bandLegend).toBeVisible();
  const legendRight = await bandLegend.evaluate((node) => node.getBoundingClientRect().right);
  // The band line moves up into the row the hidden readout leaves.
  const titleTop = await legendRows.first().evaluate((node) => node.getBoundingClientRect().top);
  const bandTop = await bandLegend.evaluate((node) => node.getBoundingClientRect().top);
  expect(bandTop - titleTop).toBeGreaterThan(10);
  expect(bandTop - titleTop).toBeLessThan(26);
  const axisLeft = await chart
    .locator('[data-layer="axes"] text:not([text-anchor])')
    .first()
    .evaluate((node) => node.getBoundingClientRect().left);
  expect(legendRight).toBeLessThan(axisLeft);
  const timeLabels = chart.locator('[data-layer="axes"] text[text-anchor="middle"]');
  const shownLabels = await timeLabels.evaluateAll((nodes) =>
    nodes.filter((node) => getComputedStyle(node).display !== 'none').map((n) => n.textContent)
  );
  expect(shownLabels.length).toBeGreaterThan(1);
  expect(shownLabels.length).toBeLessThan(await timeLabels.count());
  expect(new Set(shownLabels).size).toBe(shownLabels.length);
  const labelsInside = await timeLabels.evaluateAll((nodes) =>
    nodes
      .filter((node) => getComputedStyle(node).display !== 'none')
      .every((node) => {
        const box = node.closest('svg')?.getBoundingClientRect();
        const label = node.getBoundingClientRect();
        return box !== undefined && label.left >= box.left && label.right <= box.right;
      })
  );
  expect(labelsInside).toBe(true);

  // The venue pill stays on one line.
  const pill = page.getByText('Non-custodial L1 DEX');
  const pillLines = await pill.evaluate((node) => {
    const lineHeight = parseFloat(getComputedStyle(node).lineHeight);
    const range = document.createRange();
    range.selectNodeContents(node);
    return Math.round(range.getBoundingClientRect().height / lineHeight);
  });
  expect(pillLines).toBe(1);

  await page.getByRole('button', { name: 'Submit Paper Long (market)' }).click();
  await expect(page.getByText('Recent Paper Fills (1)')).toBeVisible();
  await expect(page.getByText('Simulated', { exact: true })).toBeVisible();

  // Each table scrolls sideways inside its own region; the page itself does not.
  const fills = page.getByRole('region', { name: 'Recent paper fills, scrolls sideways' });
  const overflow = await fills.evaluate((node) => node.scrollWidth > node.clientWidth);
  expect(overflow).toBe(true);
  await expect(page.getByText('Scroll sideways for more columns').first()).toBeVisible();
  await fills.scrollIntoViewIfNeeded();
  await fills.evaluate((node) => node.scrollTo({ left: node.scrollWidth }));
  await expect(fills.getByRole('columnheader', { name: 'Trade PnL' })).toBeInViewport();
  const pageOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth
  );
  expect(pageOverflow).toBe(false);
});
