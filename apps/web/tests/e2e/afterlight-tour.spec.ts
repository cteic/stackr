import { expect, test, type Page } from '@playwright/test';

// The two-asset tour is a sample held in memory. It must not ask any wallet,
// price or model endpoint for anything: not another origin, not the app's own
// API proxies or its MCP route.
function recordDataRequests(page: Page): string[] {
  const requests: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    const appOrigin = new URL(page.url() === 'about:blank' ? request.url() : page.url()).origin;
    const isData =
      url.origin !== appOrigin || url.pathname.startsWith('/api/') || url.pathname === '/mcp';
    if (isData && !url.protocol.startsWith('data')) requests.push(`${request.method()} ${url}`);
  });
  return requests;
}

async function chooseAfterlight(page: Page) {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('theme', 'afterlight');
      sessionStorage.setItem('seeded', '1');
    }
  });
}

const total = (page: Page) => page.getByTestId('tour-total');

// The wallet connection libraries write their own version and connection
// keys when any page starts. Those are not the tour's, so they are left out.
const WALLET_LIBRARY_KEYS = ['rk-version', 'wagmi.store'];

function appStorage(page: Page): Promise<string> {
  return page.evaluate(
    (ignored) =>
      JSON.stringify(
        Object.entries(localStorage)
          .filter(([key]) => !ignored.includes(key))
          .sort()
      ),
    WALLET_LIBRARY_KEYS
  );
}

test.describe('Afterlight first visit', () => {
  test('a visitor with nothing stored still gets the shipped first-run hero', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Portfolio' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Launch demo' })).toHaveCount(0);
    await expect(page.locator('html')).toHaveClass(/theme-terminal/);
  });

  test('with Afterlight chosen, the empty dashboard is the landing page', async ({ page }) => {
    await chooseAfterlight(page);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(
      page.getByRole('heading', { level: 1 }).getByAltText('Stack sats. Stay human.')
    ).toBeVisible();
    await expect(page.getByRole('region', { name: 'Get started' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Watch a wallet' })).toHaveAttribute(
      'href',
      '/wallet/add'
    );
    await expect(page.getByRole('link', { name: 'Add a holding' })).toHaveAttribute(
      'href',
      '/holdings/add'
    );
    await expect(page.getByRole('button', { name: 'Load demo portfolio' })).toBeVisible();
  });

  test('the lens is a local toggle that Escape dismisses and the mask covers', async ({ page }) => {
    await chooseAfterlight(page);
    const requests = recordDataRequests(page);
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    requests.length = 0;

    const lens = page.getByRole('button', { name: /Agent lens/ });
    await expect(lens).toHaveAttribute('aria-pressed', 'false');
    await lens.click();
    await expect(lens).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('lens-readout')).toHaveText('142,500,000 sats');
    await expect(page.getByText('It grants no access.')).toBeVisible();

    await page.getByRole('button', { name: 'Hide balances' }).click();
    await expect(page.getByTestId('lens-readout')).not.toContainText('142,500,000');
    await expect(page.getByTestId('landing-total')).not.toContainText('136,2');
    await page.getByRole('button', { name: 'Show balances' }).click();
    await expect(page.getByTestId('lens-readout')).toHaveText('142,500,000 sats');

    await page.keyboard.press('Escape');
    await expect(lens).toHaveAttribute('aria-pressed', 'false');
    await expect(lens).toBeFocused();
    expect(requests).toEqual([]);
  });

  test('the landing works with motion paused and with reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await chooseAfterlight(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'Pause motion' }).click();
    await expect(page.getByRole('button', { name: 'Play motion' })).toBeVisible();
    await page.getByRole('button', { name: /Agent lens/ }).click();
    await expect(page.getByTestId('lens-readout')).toBeVisible();
    await page.getByRole('link', { name: 'Launch demo' }).click();
    await expect(page).toHaveURL(/\/demo$/);
    await expect(total(page)).toHaveText('€136,200');
  });

  test('the stored Reduced setting shows the still with no rain', async ({ page }) => {
    await chooseAfterlight(page);
    await page.addInitScript(() => {
      localStorage.setItem(
        'stackr-settings',
        JSON.stringify({ state: { motion: 'reduced' }, version: 3 })
      );
    });
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Motion reduced in Settings' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced');
    await expect(page.getByRole('region', { name: 'Get started' }).locator('canvas')).toHaveCount(
      0
    );
    await expect(page.getByRole('button', { name: /motion/ })).toHaveCount(0);
    await page.getByRole('button', { name: /Agent lens/ }).click();
    await expect(page.getByTestId('lens-readout')).toBeVisible();
    await expect
      .poll(() =>
        page
          .locator('[data-afterlight-fx]')
          .evaluate((element) => getComputedStyle(element).animationName)
      )
      .toBe('none');
  });

  test('pausing the landing also stops the coin animation in the workspace', async ({ page }) => {
    await chooseAfterlight(page);
    await page.goto('/');
    await expect(page.getByRole('region', { name: 'Get started' }).locator('canvas')).toHaveCount(
      1
    );
    await page.getByRole('button', { name: 'Pause motion' }).click();
    await expect(page.getByRole('region', { name: 'Get started' }).locator('canvas')).toHaveCount(
      0
    );
    await page.getByRole('button', { name: 'Load demo portfolio' }).click();
    await expect(page.getByText('Synthetic demo portfolio')).toBeVisible();
    const coin = page.getByRole('main').locator('.chain-coin').first();
    await expect(coin).toBeVisible();
    await expect
      .poll(() => coin.evaluate((element) => getComputedStyle(element).animationName))
      .toBe('none');
  });

  test('without a pause the coins keep their animation in Afterlight', async ({ page }) => {
    await chooseAfterlight(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'Load demo portfolio' }).click();
    const coin = page.getByRole('main').locator('.chain-coin').first();
    await expect(coin).toBeVisible();
    await expect
      .poll(() => coin.evaluate((element) => getComputedStyle(element).animationName))
      .toBe('chain-coin-bob');
  });

  test('on another theme the Reduced setting stops the coins and the default leaves them', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Load demo portfolio' }).click();
    const coin = page.getByRole('main').locator('.chain-coin').first();
    await expect(coin).toBeVisible();
    await expect(page.locator('html')).toHaveClass(/theme-terminal/);
    await expect
      .poll(() => coin.evaluate((element) => getComputedStyle(element).animationName))
      .toBe('chain-coin-bob');

    await page.goto('/settings');
    await page
      .getByRole('group', { name: 'Motion' })
      .getByRole('button', { name: 'Reduced' })
      .click();
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced');
    await expect
      .poll(() => coin.evaluate((element) => getComputedStyle(element).animationName))
      .toBe('none');
  });

  test('loading the full sample from the landing opens the workspace with its demo label', async ({
    page,
  }) => {
    await chooseAfterlight(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'Load demo portfolio' }).click();
    await expect(page.getByText('Synthetic demo portfolio')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Portfolio' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Launch demo' })).toHaveCount(0);
  });
});

test.describe('Afterlight tour', () => {
  test('one 25,000 sat receipt reads the same on every screen and undoes cleanly', async ({
    page,
  }) => {
    const requests = recordDataRequests(page);
    await page.goto('/');
    const storageBefore = await appStorage(page);
    requests.length = 0;
    await page.goto('/demo');
    await page.waitForLoadState('networkidle');

    await expect(total(page)).toHaveText('€136,200');
    await page
      .getByRole('group', { name: 'Bitcoin unit' })
      .getByRole('button', { name: 'sats' })
      .click();
    await expect(page.getByText('142,500,000 sats')).toBeVisible();
    await expect(page.getByText('18,500 STX')).toBeVisible();

    await page.getByRole('button', { name: 'Simulate +25,000 sats' }).click();
    await expect(total(page)).toHaveText('€136,220');
    await expect(page.getByText('142,525,000 sats')).toBeVisible();
    await expect(page.getByText('€114,020')).toBeVisible();
    await expect(page.getByText('€22,200')).toBeVisible();
    await expect(page.getByTestId('tour-deposit-note')).toHaveText(
      '+€20 deposit, counted separately'
    );
    await expect(page.getByText('+€2,408.75 (+1.80%) market · 1D')).toBeVisible();

    await page
      .getByRole('navigation', { name: 'Tour' })
      .first()
      .getByRole('link', { name: 'Activity' })
      .click();
    const first = page.getByTestId('tour-activity').getByRole('listitem').first();
    await expect(first).toContainText('Simulated deposit');
    await expect(first).toContainText('+25,000 sats');
    await expect(first).toContainText('+€20');

    await page
      .getByRole('navigation', { name: 'Tour' })
      .first()
      .getByRole('link', { name: 'Agent', exact: true })
      .click();
    await page.getByRole('button', { name: 'What just came in?' }).click();
    await expect(page.getByTestId('tour-answer')).toContainText('deposit of €20');
    await expect(page.getByTestId('tour-answer')).toContainText('not a market gain');
    await expect(page.getByText('Source: Local activity list')).toBeVisible();

    await page
      .getByRole('navigation', { name: 'Tour' })
      .first()
      .getByRole('link', { name: 'Portfolio' })
      .click();
    await page.getByRole('button', { name: 'Undo demo deposit' }).click();
    await expect(total(page)).toHaveText('€136,200');
    await expect(page.getByText('142,500,000 sats')).toBeVisible();
    await expect(page.getByTestId('tour-deposit-note')).toHaveCount(0);

    expect(requests).toEqual([]);
    expect(await appStorage(page)).toBe(storageBefore);
  });

  test('hiding balances removes amounts from Portfolio, Wallets, Activity and Agent', async ({
    page,
  }) => {
    await page.goto('/demo');
    await page.getByRole('button', { name: 'Simulate +25,000 sats' }).click();
    await page.getByRole('button', { name: 'Hide balances' }).click();
    await expect(page.getByRole('button', { name: 'Show balances' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );

    const personal = /136,2|114,0|22,200|142,5|1\.425|18,500|25,000 sats|€20\b/;
    const nav = page.getByRole('navigation', { name: 'Tour' }).first();
    for (const destination of ['Portfolio', 'Wallets', 'Activity', 'Agent']) {
      await nav.getByRole('link', { name: destination, exact: true }).click();
      await expect(page.getByRole('heading', { level: 1, name: destination })).toBeVisible();
      const main = page.getByRole('main');
      expect(await main.innerText()).not.toMatch(personal);
      const labels = await main
        .locator('[aria-label]')
        .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label') ?? ''));
      for (const label of labels) expect(label).not.toMatch(personal);
    }
    await page.getByRole('button', { name: "What's the spread?" }).click();
    await expect(page.getByTestId('tour-answer')).toContainText('The spread is €10.');
  });

  test('exit resets the tour and leaves the stored theme and workspace alone', async ({ page }) => {
    await page.goto('/');
    const themeBefore = await page.evaluate(() => localStorage.getItem('theme'));
    await page.goto('/demo');
    await page.getByRole('button', { name: 'Simulate +25,000 sats' }).click();
    await expect(total(page)).toHaveText('€136,220');
    await page.getByRole('button', { name: /Exit/ }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('region', { name: 'Get started' })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe(themeBefore);
    await expect(page.locator('html')).toHaveClass(/theme-terminal/);

    await page.goto('/demo');
    await expect(total(page)).toHaveText('€136,200');
  });

  test('exit clears the deposit without a reload', async ({ page }) => {
    await chooseAfterlight(page);
    await page.goto('/demo');
    await page.evaluate(() => sessionStorage.setItem('same-document', '1'));
    await page.getByRole('button', { name: 'Simulate +25,000 sats' }).click();
    await expect(total(page)).toHaveText('€136,220');
    await page.getByRole('button', { name: /Exit/ }).click();
    await page.getByRole('link', { name: 'Launch demo' }).click();
    await expect(page).toHaveURL(/\/demo$/);
    await expect(total(page)).toHaveText('€136,200');
    expect(await page.evaluate(() => performance.getEntriesByType('navigation').length)).toBe(1);
  });

  test('opening real settings from the tour resets it, and a wallet ignores the Activity filter', async ({
    page,
  }) => {
    await page.goto('/demo/activity');
    await page.getByRole('button', { name: 'Out', exact: true }).click();
    await expect(page.getByTestId('tour-activity').getByRole('listitem')).toHaveCount(1);

    const tourNav = page.getByRole('navigation', { name: 'Tour' }).first();
    await tourNav.getByRole('link', { name: 'Wallets' }).click();
    await page.locator('a[href="/demo/wallets/stx"]').first().click();
    await expect(page.getByRole('listitem').filter({ hasText: 'Received' })).toHaveCount(1);

    await tourNav.getByRole('link', { name: 'Settings' }).click();
    await page.getByRole('link', { name: 'Open real settings' }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await page.goBack();
    await tourNav.getByRole('link', { name: 'Activity' }).click();
    await expect(page.getByTestId('tour-activity').getByRole('listitem')).toHaveCount(3);
  });

  test('markets switches between candles and depth, and labs keeps samples apart from the tools', async ({
    page,
  }) => {
    await page.goto('/demo/markets');
    await expect(page.getByRole('img', { name: /Illustrative BTC\/EUR candles/ })).toBeVisible();
    await page.getByRole('button', { name: 'Depth' }).click();
    await expect(page.getByRole('img', { name: /Sample BTC\/EUR order book depth/ })).toBeVisible();
    await expect(page.getByText('Sample order book. Not a live book.')).toBeVisible();

    await page.goto('/demo/labs');
    await page.getByRole('button', { name: 'Receipt' }).click();
    await expect(page.getByText('Paid, no result', { exact: false }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open the receipt viewer' })).toHaveAttribute(
      'href',
      '/labs/lightning'
    );
  });
});

test.describe('Afterlight tour on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the tab bar has one current tab and More reaches Activity, Labs and Settings', async ({
    page,
  }) => {
    await page.goto('/demo');
    const tabs = page.getByRole('navigation', { name: 'Tour' }).last();
    await expect(tabs.locator('[aria-current="page"]')).toHaveCount(1);
    await expect(tabs.getByRole('link', { name: 'Portfolio' })).toHaveAttribute(
      'aria-current',
      'page'
    );

    await page.getByRole('button', { name: 'More tour destinations' }).click();
    for (const name of ['Activity', 'Labs', 'Settings']) {
      await expect(page.getByRole('menuitem', { name })).toBeVisible();
    }
    await page.getByRole('menuitem', { name: 'Activity' }).click();
    await expect(page).toHaveURL(/\/demo\/activity$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Activity' })).toBeVisible();
  });

  for (const width of [320, 375, 390, 430, 768, 1024, 1280, 1440]) {
    test(`no sideways scroll at ${width}px on the tour and the landing`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await chooseAfterlight(page);
      for (const path of ['/', '/demo', '/demo/markets', '/demo/agent']) {
        await page.goto(path);
        await page.waitForLoadState('networkidle');
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth
        );
        expect(overflow, `${path} at ${width}px`).toBeLessThanOrEqual(0);
      }
    });
  }
});
