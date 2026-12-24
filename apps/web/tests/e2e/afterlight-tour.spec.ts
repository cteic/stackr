import { expect, test, type Page } from '@playwright/test';

import { loadDemoPortfolio, openLanding } from './fixtures/landing';
import { STORED_THEMES, storeTheme } from './fixtures/stored-theme';
import { storeDemoWallet } from './fixtures/stored-wallets';
import {
  blockTourMarket,
  isExemptTourRequest,
  isTourMarketRequest,
  LIVE_TOTAL,
  serveTourMarket,
  type ObservedRequest,
} from './fixtures/tour-market';

// The two-asset tour holds sample balances in memory. The only requests it
// may make are public market data lookups for BTC and STX prices, which carry
// no address. It must not ask any wallet or model endpoint for anything: not
// another origin, not the app's own API proxies or its MCP route.
function recordDataRequests(page: Page): string[] {
  const requests: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    const appOrigin = new URL(page.url() === 'about:blank' ? request.url() : page.url()).origin;
    const isData =
      url.origin !== appOrigin || url.pathname.startsWith('/api/') || url.pathname === '/mcp';
    if (isData && !url.protocol.startsWith('data') && !isExemptTourRequest(request)) {
      requests.push(`${request.method()} ${url}`);
    }
  });
  return requests;
}

// Unless a test serves fixed market data, the tour's market sources fail, so
// every figure is the labelled sample and stays the same from run to run.
test.beforeEach(async ({ page }) => {
  await blockTourMarket(page);
});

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
  test('a visitor with nothing stored gets Afterlight and its landing', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveClass(/theme-afterlight/);
    await expect(page.locator('html')).not.toHaveClass(/theme-terminal/);
    await expect(
      page.getByRole('heading', { level: 1 }).getByAltText('Stack sats. Stay human.')
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Launch demo' })).toHaveAttribute('href', '/demo');
    // The default is not a choice, so nothing is written for it.
    expect(await page.evaluate(() => localStorage.getItem('theme'))).toBeNull();
  });

  test('the server sends the Afterlight class, so a page without scripts is not Terminal', async ({
    browser,
  }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.locator('html')).toHaveClass(/theme-afterlight/);
    await expect(page.locator('html')).not.toHaveClass(/theme-terminal/);
    await expect(page.getByRole('link', { name: 'Launch demo' })).toBeVisible();
    await context.close();
  });

  test('before the app hydrates, a first visit is already Afterlight', async ({ page }) => {
    // Only the inline theme script runs: every script file is refused, so
    // React never hydrates and the page stays as first painted.
    await page.route('**/*', (route) =>
      route.request().resourceType() === 'script' ? route.abort() : route.continue()
    );
    await page.goto('/');
    await expect(page.locator('html')).toHaveClass(/theme-afterlight/);
    await expect(page.locator('html')).not.toHaveClass(/theme-terminal/);
    await expect(page.getByRole('link', { name: 'Launch demo' })).toBeVisible();
  });

  test('before the app hydrates, a stored Terminal theme shows no Afterlight landing', async ({
    page,
  }) => {
    await storeTheme(page, 'terminal');
    await page.route('**/*', (route) =>
      route.request().resourceType() === 'script' ? route.abort() : route.continue()
    );
    await page.goto('/');
    await expect(page.locator('html')).toHaveClass(/theme-terminal/);
    await expect(page.locator('html')).not.toHaveClass(/theme-afterlight/);
    await expect(page.getByRole('link', { name: 'Launch demo' })).toBeHidden();
  });

  test('before the app hydrates, a visitor who tracks a wallet is not shown the landing', async ({
    page,
  }) => {
    await storeDemoWallet(page);
    await page.route('**/*', (route) =>
      route.request().resourceType() === 'script' ? route.abort() : route.continue()
    );
    await page.goto('/');
    await expect(page.locator('html')).toHaveClass(/theme-afterlight/);
    await expect(page.getByRole('link', { name: 'Launch demo' })).toBeHidden();
  });

  test('once the app has mounted, the first-paint mark is gone and removing the wallet shows the landing', async ({
    page,
  }) => {
    await storeDemoWallet(page);
    await page.goto('/');
    await expect(page.getByText('Synthetic demo portfolio')).toBeVisible();
    await page.getByRole('button', { name: 'Remove demo portfolio' }).click();
    await expect(page.getByRole('link', { name: 'Launch demo' })).toBeVisible();
  });

  for (const theme of STORED_THEMES) {
    test(`a stored ${theme} theme survives a reload untouched`, async ({ page }) => {
      await storeTheme(page, theme);
      await page.goto('/');
      const expectedClass = theme === 'custom' ? 'theme-terminal' : `theme-${theme}`;
      await expect(page.locator('html')).toHaveClass(new RegExp(expectedClass));
      await page.reload();
      await expect(page.locator('html')).toHaveClass(new RegExp(expectedClass));
      expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe(theme);
      if (theme === 'afterlight') {
        await expect(page.getByRole('link', { name: 'Launch demo' })).toBeVisible();
      } else {
        await expect(page.locator('html')).not.toHaveClass(/theme-afterlight/);
        await expect(page.getByRole('heading', { level: 1, name: 'Portfolio' })).toBeVisible();
        await expect(page.getByRole('link', { name: 'Launch demo' })).toHaveCount(0);
      }
    });
  }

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
    await openLanding(page);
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
    await openLanding(page);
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
    await openLanding(page);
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
    await openLanding(page);
    await expect(page.getByRole('region', { name: 'Get started' }).locator('canvas')).toHaveCount(
      1
    );
    await page.getByRole('button', { name: 'Pause motion' }).click();
    await expect(page.getByRole('region', { name: 'Get started' }).locator('canvas')).toHaveCount(
      0
    );
    await loadDemoPortfolio(page);
    await expect(page.getByText('Synthetic demo portfolio')).toBeVisible();
    const coin = page.getByRole('main').locator('.chain-coin').first();
    await expect(coin).toBeVisible();
    await expect
      .poll(() => coin.evaluate((element) => getComputedStyle(element).animationName))
      .toBe('none');
  });

  test('without a pause the coins keep their animation in Afterlight', async ({ page }) => {
    await chooseAfterlight(page);
    await openLanding(page);
    await loadDemoPortfolio(page);
    const coin = page.getByRole('main').locator('.chain-coin').first();
    await expect(coin).toBeVisible();
    await expect
      .poll(() => coin.evaluate((element) => getComputedStyle(element).animationName))
      .toBe('chain-coin-bob');
  });

  test('on another theme the Reduced setting stops the coins and the default leaves them', async ({
    page,
  }) => {
    await storeTheme(page, 'terminal');
    await page.goto('/');
    await loadDemoPortfolio(page);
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
    await openLanding(page);
    await loadDemoPortfolio(page);
    await expect(page.getByText('Synthetic demo portfolio')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Portfolio' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Launch demo' })).toHaveCount(0);
  });
});

/** What a visitor could see between activating "Launch demo" and the tour. */
interface LaunchTrace {
  /** When the link was activated, in page milliseconds. */
  activatedAt: number | null;
  /** When the browser first asked for `/demo` after that, in page milliseconds. */
  requestedAt: number | null;
  /** The scene had an animation running while the address was still `/`. */
  animatedOnLanding: boolean;
  /** The scene was painted partly faded while the address was still `/`. */
  fadedOnLanding: boolean;
}

const LAUNCH_TRACE_KEY = 'launch-trace';

function scene(page: Page) {
  return page.getByRole('img', { name: /^A courier with long locs/ });
}

/**
 * Watches the rendered scene and the address from inside the page, so nothing
 * is missed between two test steps. The trace is kept in session storage, so
 * it outlives a full page navigation in the tab.
 */
async function traceLaunch(page: Page) {
  await scene(page).evaluate((stage, key) => {
    const trace: LaunchTrace = {
      activatedAt: null,
      requestedAt: null,
      animatedOnLanding: false,
      fadedOnLanding: false,
    };
    function save() {
      sessionStorage.setItem(key, JSON.stringify(trace));
    }
    function onActivate() {
      if (trace.activatedAt !== null) return;
      trace.activatedAt = performance.now();
      save();
    }
    document.addEventListener('click', onActivate, true);
    document.addEventListener('auxclick', onActivate, true);
    // A request's entry carries the moment it was sent, on the same clock as
    // the activation, so the wait is measured without the server's own time.
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (trace.activatedAt === null || trace.requestedAt !== null) continue;
        if (entry.startTime < trace.activatedAt) continue;
        if (new URL(entry.name).pathname !== '/demo') continue;
        trace.requestedAt = entry.startTime;
        save();
      }
    }).observe({ type: 'resource' });
    setInterval(() => {
      if (location.pathname !== '/' || !stage.isConnected) return;
      const animated = stage.getAnimations().length > 0;
      const faded = Number(getComputedStyle(stage).opacity) < 1;
      if ((!animated || trace.animatedOnLanding) && (!faded || trace.fadedOnLanding)) return;
      trace.animatedOnLanding = trace.animatedOnLanding || animated;
      trace.fadedOnLanding = trace.fadedOnLanding || faded;
      save();
    }, 5);
    save();
  }, LAUNCH_TRACE_KEY);
}

function isLaunchTrace(value: unknown): value is LaunchTrace {
  if (typeof value !== 'object' || value === null) return false;
  const isTime = (time: unknown) => time === null || typeof time === 'number';
  return (
    'activatedAt' in value &&
    isTime(value.activatedAt) &&
    'requestedAt' in value &&
    isTime(value.requestedAt) &&
    'animatedOnLanding' in value &&
    typeof value.animatedOnLanding === 'boolean' &&
    'fadedOnLanding' in value &&
    typeof value.fadedOnLanding === 'boolean'
  );
}

async function launchTrace(page: Page): Promise<LaunchTrace> {
  const raw = await page.evaluate((key) => sessionStorage.getItem(key), LAUNCH_TRACE_KEY);
  const parsed: unknown = JSON.parse(raw ?? 'null');
  if (!isLaunchTrace(parsed)) throw new Error(`no launch trace was recorded: ${raw}`);
  return parsed;
}

/** Milliseconds from activating the link to the browser asking for `/demo`. */
async function launchWait(page: Page): Promise<number> {
  await expect.poll(async () => (await launchTrace(page)).requestedAt).not.toBeNull();
  const trace = await launchTrace(page);
  if (trace.activatedAt === null || trace.requestedAt === null) {
    throw new Error('the launch was never activated');
  }
  return trace.requestedAt - trace.activatedAt;
}

/** The scene never animated or faded on the landing after the activation. */
async function expectNoTransition(page: Page) {
  const trace = await launchTrace(page);
  expect(trace.animatedOnLanding).toBe(false);
  expect(trace.fadedOnLanding).toBe(false);
}

// The transition holds the route change for 450ms, and for 600ms when the
// animation never reports its end. A launch that skips it must leave sooner
// than the transition would allow, and one that falls back within a second.
const NO_TRANSITION_LIMIT_MS = 300;
const TRANSITION_HOLD_MS = 400;
const FALLBACK_HOLD_MS = 550;
const FALLBACK_LIMIT_MS = 1000;

test.describe('Afterlight launch transition', () => {
  test('with motion on, Launch demo plays the transition and then opens the tour', async ({
    page,
  }) => {
    await openLanding(page);
    const launch = page.getByRole('link', { name: 'Launch demo' });
    await expect(page.getByRole('button', { name: 'Pause motion' })).toBeVisible();
    await traceLaunch(page);
    await launch.click();
    await expect(page).toHaveURL(/\/demo$/);
    await expect(total(page)).toHaveText('€136,200');
    expect(await launchWait(page)).toBeGreaterThanOrEqual(TRANSITION_HOLD_MS);
    const trace = await launchTrace(page);
    expect(trace.animatedOnLanding).toBe(true);
    expect(trace.fadedOnLanding).toBe(true);
  });

  test('the route still changes when the animation never reports its end', async ({ page }) => {
    await openLanding(page);
    await expect(page.getByRole('button', { name: 'Pause motion' })).toBeVisible();
    await page.addStyleTag({
      content: '.afterlight-stage, .afterlight-launch-copy { animation: none !important; }',
    });
    await traceLaunch(page);
    await page.getByRole('link', { name: 'Launch demo' }).click();
    await expect(page).toHaveURL(/\/demo$/);
    const wait = await launchWait(page);
    // The click was held for the whole fallback, and the wait still ended.
    expect(wait).toBeGreaterThanOrEqual(FALLBACK_HOLD_MS);
    expect(wait).toBeLessThanOrEqual(FALLBACK_LIMIT_MS);
  });

  test('with motion paused, Launch demo opens the tour with no transition', async ({ page }) => {
    await openLanding(page);
    await page.getByRole('button', { name: 'Pause motion' }).click();
    await traceLaunch(page);
    await page.getByRole('link', { name: 'Launch demo' }).click();
    await expect(page).toHaveURL(/\/demo$/);
    await expect(total(page)).toHaveText('€136,200');
    expect(await launchWait(page)).toBeLessThan(NO_TRANSITION_LIMIT_MS);
    await expectNoTransition(page);
  });

  test('with the stored Reduced setting, Launch demo opens the tour with no transition', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        'stackr-settings',
        JSON.stringify({ state: { motion: 'reduced' }, version: 3 })
      );
    });
    await openLanding(page);
    await expect(page.getByRole('link', { name: 'Motion reduced in Settings' })).toBeVisible();
    await traceLaunch(page);
    await page.getByRole('link', { name: 'Launch demo' }).click();
    await expect(page).toHaveURL(/\/demo$/);
    expect(await launchWait(page)).toBeLessThan(NO_TRANSITION_LIMIT_MS);
    await expectNoTransition(page);
  });

  test('when the system asks for reduced motion, Launch demo opens the tour with no transition', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openLanding(page);
    await expect(page.getByRole('button', { name: /motion/ })).toBeVisible();
    await traceLaunch(page);
    await page.getByRole('link', { name: 'Launch demo' }).click();
    await expect(page).toHaveURL(/\/demo$/);
    expect(await launchWait(page)).toBeLessThan(NO_TRANSITION_LIMIT_MS);
    await expectNoTransition(page);
  });

  test('the keyboard activates Launch demo as a plain link', async ({ page }) => {
    await openLanding(page);
    await expect(page.getByRole('button', { name: 'Pause motion' })).toBeVisible();
    await traceLaunch(page);
    await page.getByRole('link', { name: 'Launch demo' }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/demo$/);
    expect(await launchWait(page)).toBeLessThan(NO_TRANSITION_LIMIT_MS);
    await expectNoTransition(page);
  });

  test('a modifier click opens the tour in a new tab and leaves the landing as it was', async ({
    page,
    context,
  }) => {
    await openLanding(page);
    await expect(page.getByRole('button', { name: 'Pause motion' })).toBeVisible();
    await traceLaunch(page);
    const opened = context.waitForEvent('page');
    await page.getByRole('link', { name: 'Launch demo' }).click({ modifiers: ['ControlOrMeta'] });
    const tab = await opened;
    await expect(tab).toHaveURL(/\/demo$/);
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('link', { name: 'Launch demo' })).toBeVisible();
    // The landing is watched past the transition's limit: it never starts.
    await page.waitForTimeout(800);
    await expectNoTransition(page);
    await expect(scene(page)).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
  });

  test('a middle click does not start the transition on the landing', async ({ page }) => {
    await openLanding(page);
    await expect(page.getByRole('button', { name: 'Pause motion' })).toBeVisible();
    await traceLaunch(page);
    await page.getByRole('link', { name: 'Launch demo' }).click({ button: 'middle' });
    // Where a middle click leads is the browser's choice. What must hold is
    // that the landing did not start its transition, so wait past its limit.
    await page.waitForTimeout(800);
    await expectNoTransition(page);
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
    await storeTheme(page, 'terminal');
    await page.goto('/');
    const themeBefore = await page.evaluate(() => localStorage.getItem('theme'));
    expect(themeBefore).toBe('terminal');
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
    await expect(page.getByRole('img', { name: /Sample BTC\/EUR candles/ })).toBeVisible();
    await page.getByRole('button', { name: 'Depth' }).click();
    await expect(page.getByRole('img', { name: /Sample BTC\/EUR order book depth/ })).toBeVisible();
    await expect(page.getByTestId('tour-chart-note')).toHaveText(
      /^Sample order book around the current price/
    );

    await page.goto('/demo/labs');
    await page.getByRole('button', { name: 'Receipt' }).click();
    await expect(page.getByText('Paid, no result', { exact: false }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open the receipt viewer' })).toHaveAttribute(
      'href',
      '/labs/lightning'
    );
  });
});

test.describe('Afterlight tour market data', () => {
  test('only the exact market lookups the tour sends are exempt from the request check', () => {
    const base = 'https://api.coingecko.com/api/v3';
    const allowed = [
      `${base}/simple/price?ids=bitcoin,blockstack&vs_currencies=eur,usd&include_24hr_change=true`,
      `${base}/coins/bitcoin/market_chart?vs_currency=eur&days=1`,
      `${base}/coins/blockstack/market_chart?vs_currency=eur&days=30`,
    ];
    const refused = [
      `${base}/simple/price?ids=bitcoin,ethereum&vs_currencies=eur,usd&include_24hr_change=true`,
      `${base}/simple/price?ids=bitcoin,blockstack&vs_currencies=eur,usd&include_24hr_change=true&address=bc1q`,
      `${base}/simple/price?ids=bitcoin,blockstack&vs_currencies=usd&include_24hr_change=true`,
      `${base}/coins/ethereum/market_chart?vs_currency=eur&days=1`,
      `${base}/coins/bitcoin/market_chart?vs_currency=eur&days=1&wallet=x`,
      `${base}/coins/bitcoin/market_chart?vs_currency=eur&days=1&days=7`,
      `http://api.coingecko.com/api/v3/coins/bitcoin/market_chart?vs_currency=eur&days=1`,
    ];
    for (const url of allowed) expect(isTourMarketRequest(new URL(url)), url).toBe(true);
    for (const url of refused) expect(isTourMarketRequest(new URL(url)), url).toBe(false);
  });

  test('only a bodyless GET of an allowed lookup is exempt, never a request with a body', () => {
    const url = `https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,blockstack&vs_currencies=eur,usd&include_24hr_change=true`;
    function observed(method: string, body: string | null): ObservedRequest {
      return { method: () => method, url: () => url, postData: () => body };
    }
    expect(isExemptTourRequest(observed('GET', null))).toBe(true);
    expect(isExemptTourRequest(observed('POST', '{"address":"bc1qexample"}'))).toBe(false);
    expect(isExemptTourRequest(observed('POST', null))).toBe(false);
    expect(isExemptTourRequest(observed('GET', 'address=bc1qexample'))).toBe(false);
  });

  test('an address-bearing POST to an allowed lookup URL is recorded and fails the check', async ({
    page,
  }) => {
    await serveTourMarket(page);
    const requests = recordDataRequests(page);
    await page.goto('/demo');
    await expect(total(page)).toHaveText(LIVE_TOTAL);
    // The tour's own lookups are exempt.
    expect(requests).toEqual([]);

    const url = `https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,blockstack&vs_currencies=eur,usd&include_24hr_change=true`;
    await page.evaluate(async (target) => {
      await fetch(target, {
        method: 'POST',
        body: JSON.stringify({ address: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq' }),
      }).catch(() => undefined);
    }, url);
    await expect.poll(() => requests).toEqual([`POST ${url}`]);
  });

  test('with live market data, sample balances are valued at the live price on every screen', async ({
    page,
  }) => {
    await serveTourMarket(page);
    const requests = recordDataRequests(page);
    const market: string[] = [];
    page.on('request', (request) => {
      if (isExemptTourRequest(request)) market.push(request.url());
    });

    await page.goto('/demo');
    await expect(total(page)).toHaveText(LIVE_TOTAL);
    await expect(page.getByTestId('tour-value-note')).toHaveText(
      'Sample balances at live EUR prices. The chart replays real prices over the range.'
    );
    await expect(page.getByTestId('feed-tag').first()).toHaveText('Live prices');

    await page.getByRole('button', { name: /Simulate \+25,000 sats/ }).click();
    await expect(total(page)).toHaveText('€137,522.50');
    await expect(page.getByTestId('tour-deposit-note')).toHaveText(
      '+€22.50 deposit, counted separately'
    );

    await page.goto('/demo/markets');
    const book = page.getByRole('region', { name: 'Order book' });
    await expect(book.getByText('€89,990.12')).toBeVisible();
    await expect(book.getByText('€90,000.62')).toBeVisible();
    await expect(book.getByText('€10.50')).toBeVisible();
    await expect(
      page.getByRole('img', { name: /BTC\/EUR candles for the last 24 hours/ })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Depth' }).click();
    await expect(page.getByTestId('tour-chart-note')).toHaveText(
      'Live Kraken BTC/EUR order book, best ten levels each side.'
    );
    await expect(page.getByText(/Not a live/)).toHaveCount(0);

    await page.goto('/demo/agent');
    await page.getByRole('button', { name: "What's the spread?" }).click();
    await expect(page.getByTestId('tour-answer')).toHaveText(
      'The highest bid is €89,990.12. The lowest ask is €90,000.62. The spread is €10.50.'
    );

    expect(requests).toEqual([]);
    expect(market.length).toBeGreaterThan(0);
    for (const url of market) expect(url).not.toMatch(/address|wallet/i);
  });

  test('when the market lookups fail, the tour shows the sample and says so', async ({ page }) => {
    await page.goto('/demo');
    await expect(page.getByTestId('tour-value-note')).toHaveText(
      'Sample balances at sample prices. The live price lookup did not answer.',
      { timeout: 15_000 }
    );
    await expect(total(page)).toHaveText('€136,200');
    await expect(page.getByTestId('feed-tag').first()).toHaveText('Sample prices');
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
