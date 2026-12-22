import { expect, test, type Locator, type Page } from '@playwright/test';

import { openLanding } from './fixtures/landing';
import { measureLegibility } from './fixtures/portfolio-sources';
import { storeTheme } from './fixtures/stored-theme';

// The Agent page explains the read tool and answers from a fixed sample. It
// must not ask any wallet, price or model endpoint for anything: not another
// origin, not the app's own API proxies and not its MCP route.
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

async function loadDemoPortfolio(page: Page) {
  await openLanding(page);
  await page.getByRole('button', { name: 'Load demo portfolio' }).click();
  await expect(page.getByText('Synthetic demo portfolio')).toBeVisible();
}

/** How far the page is wider than the window. 0 means no sideways scroll. */
async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
}

const TRANSPARENT = 'rgba(0, 0, 0, 0)';

/** The computed bottom border, which is the underline of a header nav item. */
async function bottomBorder(target: Locator): Promise<{ width: string; color: string }> {
  return target.evaluate((node) => {
    const style = getComputedStyle(node);
    return { width: style.borderBottomWidth, color: style.borderBottomColor };
  });
}

test.describe('Agent page', () => {
  test('sends no data request on load or when a sample question is pressed', async ({ page }) => {
    const requests = recordDataRequests(page);
    await page.goto('/agent');
    await expect(page.getByRole('heading', { level: 1, name: 'Agent' })).toBeVisible();
    await page.waitForLoadState('networkidle');

    await expect(page.getByTestId('agent-source')).toHaveText('Source: Sample wallet reads');
    await page.getByRole('button', { name: 'What just came in?' }).click();
    await expect(page.getByTestId('agent-answer')).toContainText('not a market gain');
    await expect(page.getByTestId('agent-source')).toHaveText('Source: Sample activity list');
    await page.getByRole('button', { name: "What's the spread?" }).click();
    await expect(page.getByTestId('agent-source')).toHaveText('Source: Sample order book');
    await page.getByRole('button', { name: "What's in my stack?" }).click();
    await expect(page.getByTestId('agent-answer')).toContainText('€136,220');
    await page.waitForLoadState('networkidle');

    expect(requests).toEqual([]);
  });

  test('describes one read tool and says what it cannot do', async ({ page }) => {
    await page.goto('/agent');
    await expect(page.getByTestId('agent-request-shape')).toContainText('get_wallet_summary');
    await expect(page.getByText('It cannot sign a message or a transaction.')).toBeVisible();
    await expect(page.getByText('It cannot send, pay, swap or place an order.')).toBeVisible();
    await expect(page.getByText(/one public address per call/)).toBeVisible();
    await expect(page.getByText('Sample answers · not your data')).toBeVisible();
  });

  test('the machine endpoint is still an endpoint, not a page', async ({ request }) => {
    const response = await request.get('/mcp');
    expect(response.headers()['content-type'] ?? '').not.toContain('text/html');
  });
});

test.describe('Wallets and Activity', () => {
  test('an empty browser is pointed at adding a wallet', async ({ page }) => {
    await page.goto('/wallets');
    await expect(page.getByRole('heading', { level: 1, name: 'Wallets' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Add a wallet' })).toHaveAttribute(
      'href',
      '/wallet/add'
    );
    await page.goto('/activity');
    await expect(page.getByRole('heading', { level: 1, name: 'Activity' })).toBeVisible();
    await expect(page.getByText('No activity to show')).toBeVisible();
  });

  test('demo wallets are listed with their label and open their detail page', async ({ page }) => {
    await loadDemoPortfolio(page);
    await page.goto('/wallets');
    const list = page.getByRole('list', { name: 'Wallets' });
    const row = list.getByRole('link', { name: /Demo · Bitcoin Vault/ });
    await expect(row).toContainText('Watch-only');
    await expect(row).toContainText('bc1qdemo0000000000000000000000000000000001');
    await expect(row).toContainText('1.42500000 BTC');
    await row.click();
    await expect(page).toHaveURL(/\/wallet\/btc\/bc1qdemo/, { timeout: 15_000 });
  });

  test('the Bitcoin unit setting changes Bitcoin rows only and the mask hides both', async ({
    page,
  }) => {
    await loadDemoPortfolio(page);
    await page.goto('/settings');
    await page
      .getByRole('group', { name: 'Bitcoin unit' })
      .getByRole('button', { name: 'sats' })
      .click();
    await page.goto('/wallets');
    const list = page.getByRole('list', { name: 'Wallets' });
    await expect(list).toContainText('142,500,000 sats');
    await expect(list).toContainText('18,500.00 STX');
    await expect(list).not.toContainText('1.42500000 BTC');

    await page.getByRole('button', { name: 'Hide balances' }).click();
    await expect(list).not.toContainText('sats');
    await expect(list).not.toContainText('18,500.00 STX');
    await page.reload();
    await expect(page.getByRole('list', { name: 'Wallets' })).not.toContainText('142,500,000');
  });

  test('activity lists every sample row and filters the whole set', async ({ page }) => {
    await loadDemoPortfolio(page);
    await page.goto('/activity');
    const rows = page.getByRole('list', { name: 'Activity' }).getByRole('listitem');
    await expect(rows.first()).toBeVisible();
    const all = await rows.count();
    const times = await rows
      .locator('time')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('datetime') ?? ''));
    expect([...times].sort().reverse()).toEqual(times);

    await page
      .getByRole('group', { name: 'Direction' })
      .getByRole('button', { name: 'In' })
      .click();
    const incoming = await rows.count();
    await expect(rows.filter({ hasText: 'Sent' })).toHaveCount(0);
    await page
      .getByRole('group', { name: 'Direction' })
      .getByRole('button', { name: 'Out' })
      .click();
    const outgoing = await rows.count();
    await expect(rows.filter({ hasText: 'Received' })).toHaveCount(0);
    expect(incoming + outgoing).toBe(all);
  });

  test('nested wallet and transaction pages mark one parent in the header', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/wallet/btc/bc1qdemo0000000000000000000000000000000001');
    const nav = page.getByRole('banner').getByRole('navigation');
    await expect(nav.getByRole('link', { name: 'Wallets', exact: true })).toHaveAttribute(
      'aria-current',
      'page'
    );
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);

    await page.goto('/wallet/add');
    await expect(nav.getByRole('link', { name: 'Add Wallet' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);

    await page.goto('/tx/btc/000000000000000000000000000000000000000000000000000000000000de01');
    await expect(nav.getByRole('link', { name: 'Activity', exact: true })).toHaveAttribute(
      'aria-current',
      'page'
    );
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
  });

  test('the More menu reaches the less frequent pages and marks the current one', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/settings');
    await page.getByRole('button', { name: 'More' }).click();
    const menu = page.getByRole('menu', { name: 'More' });
    await expect(menu.getByRole('menuitem', { name: 'Settings' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    await expect(menu.getByRole('menuitem', { name: 'Account' })).toBeVisible();
    await menu.getByRole('menuitem', { name: 'Stock-to-flow' }).click();
    await expect(page).toHaveURL(/\/stock-to-flow/, { timeout: 15_000 });
  });

  test('the More trigger is underlined only when the current page is inside it', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const nav = page.getByRole('banner').getByRole('navigation');
    const more = nav.getByRole('button', { name: 'More' });
    const walletsLink = nav.getByRole('link', { name: 'Wallets', exact: true });

    await page.goto('/wallets');
    await expect(walletsLink).toHaveAttribute('aria-current', 'page');
    const currentLink = await bottomBorder(walletsLink);
    expect(currentLink.width).not.toBe('0px');
    expect(currentLink.color).not.toBe(TRANSPARENT);
    await expect.poll(() => bottomBorder(more)).toMatchObject({ color: TRANSPARENT });

    await page.goto('/settings');
    await expect(more).not.toHaveAttribute('aria-current');
    await expect.poll(() => bottomBorder(more)).toEqual(currentLink);
    await expect.poll(() => bottomBorder(walletsLink)).toMatchObject({ color: TRANSPARENT });
  });

  for (const width of [320, 390, 768, 1280, 1440]) {
    test(`the new pages do not scroll sideways at ${String(width)}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await loadDemoPortfolio(page);
      for (const path of ['/wallets', '/activity', '/agent', '/settings']) {
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        expect(await horizontalOverflow(page), `${path} at ${String(width)}px`).toBe(0);
      }
    });
  }
});

test.describe('New controls on the other themes', () => {
  for (const theme of ['terminal', 'kraken', 'leather', 'onyx', 'custom']) {
    test(`with ${theme} stored, the setting toggles and agent questions keep a focus ring and readable text`, async ({
      page,
    }) => {
      await storeTheme(page, theme);
      await page.goto('/settings');
      await expect(page.locator('html')).not.toHaveClass(/theme-afterlight/);
      const controls = [
        page.getByRole('group', { name: 'Bitcoin unit' }).getByRole('button', { name: 'sats' }),
        page.getByRole('group', { name: 'Motion' }).getByRole('button', { name: 'Reduced' }),
      ];
      for (const control of controls) {
        await control.focus();
        const ring = await control.evaluate((element) => {
          const style = getComputedStyle(element);
          return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
        });
        expect(ring).toEqual({ style: 'solid', width: 2 });
      }
      for (const group of ['Bitcoin unit', 'Motion']) {
        const pressed = page.getByRole('group', { name: group }).locator('[aria-pressed="true"]');
        expect((await pressed.evaluate(measureLegibility)).contrast).toBeGreaterThanOrEqual(4.5);
      }

      await page.goto('/agent');
      const question = page.getByRole('button', { name: 'What just came in?' });
      await question.focus();
      expect(await question.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe(
        'solid'
      );
      await page.keyboard.press('Enter');
      await expect(question).toHaveAttribute('aria-pressed', 'true');
      expect((await question.evaluate(measureLegibility)).contrast).toBeGreaterThanOrEqual(4.5);
    });
  }
});
