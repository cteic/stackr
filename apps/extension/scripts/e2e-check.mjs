import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Real unpacked MV3 browser extension E2E runner.
 *
 * Loads `apps/extension/dist` into a real Chromium for Testing profile,
 * discovers the live extension service worker ID, opens `popup.html`, and
 * exercises vault creation, recovery phrase backup, 5-chain account derivation,
 * QR display, Activity filtering, Send validation, and Lock/Unlock end to end.
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const distDir = resolve(root, 'dist');
const requireFromWeb = createRequire(resolve(root, '../web/package.json'));
const { chromium } = requireFromWeb('@playwright/test');
const userDataDir = mkdtempSync(resolve(tmpdir(), 'stackr-ext-e2e-'));

function resolveChromiumExecutable() {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }
  const defaultPath = chromium.executablePath();
  if (existsSync(defaultPath)) return defaultPath;

  const cacheDir = resolve(homedir(), 'Library/Caches/ms-playwright');
  if (existsSync(cacheDir)) {
    const dirs = readdirSync(cacheDir)
      .filter((name) => /^chromium-\d+$/.test(name))
      .sort()
      .reverse();
    for (const dir of dirs) {
      const candidate = resolve(
        cacheDir,
        dir,
        'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
      );
      if (existsSync(candidate)) return candidate;
    }
  }
  return undefined;
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Extension E2E assertion failed: ${message}`);
  }
}

async function run() {
  const executablePath = resolveChromiumExecutable();
  const context = await chromium.launchPersistentContext(userDataDir, {
    ...(executablePath ? { executablePath } : {}),
    headless: false,
    args: [
      '--headless=new',
      `--disable-extensions-except=${distDir}`,
      `--load-extension=${distDir}`,
      '--no-first-run',
    ],
  });

  try {
    let worker = context.serviceWorkers()[0];
    if (worker === undefined) {
      worker = await context.waitForEvent('serviceworker', { timeout: 15_000 });
    }
    const swUrl = worker.url();
    const match = /^chrome-extension:\/\/([a-z]{32})\//.exec(swUrl);
    assert(match !== null && match[1] !== undefined, `Unexpected service worker URL: ${swUrl}`);
    const extensionId = match[1];

    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.route('https://**/*', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
    );

    await page.goto(`chrome-extension://${extensionId}/popup.html`);
    await page.getByPlaceholder('Vault password (min 8 characters)').waitFor({ timeout: 10_000 });

    // Create a fresh encrypted vault.
    await page.getByPlaceholder('Vault password (min 8 characters)').fill('correct-horse-99');
    await page.getByRole('button', { name: 'Generate Encrypted Vault' }).click();

    // Lands on Backup tab showing a 12-word BIP-39 recovery phrase.
    await page.getByText('Recovery Phrase Backup').waitFor({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Hide phrase' }).click();

    // Verify all 5 derived self-custody chains render on Accounts tab.
    await page.getByRole('button', { name: 'Accounts' }).click();
    for (const chainName of ['Bitcoin', 'Stacks', 'Ethereum', 'Solana', 'Sui']) {
      await page.getByText(chainName, { exact: true }).waitFor({ timeout: 5_000 });
    }

    // Open Receive QR modal and verify SVG renders.
    await page.getByRole('button', { name: 'QR' }).first().click();
    await page.getByText(/Receive Bitcoin/).waitFor({ timeout: 5_000 });
    const svgCount = await page.locator('svg').count();
    assert(svgCount > 0, 'Expected SVG QR code in Receive view');
    await page.getByRole('button', { name: 'Back' }).click();

    // Switch to Activity tab and exercise chain filters.
    await page.getByRole('button', { name: 'Activity' }).click();
    await page.getByRole('button', { name: 'ETH', exact: true }).click();
    await page.getByRole('button', { name: 'ALL', exact: true }).click();

    // Switch to Send tab and verify form renders.
    await page.getByRole('button', { name: 'Send' }).click();
    await page.getByText(/Send BTC/i).waitFor({ timeout: 5_000 });

    // Lock -> reject wrong password -> unlock with correct password.
    await page.getByRole('button', { name: 'Lock' }).click();
    await page.getByText('Unlock Stackr Wallet').waitFor({ timeout: 5_000 });

    await page.getByPlaceholder('Enter vault password').fill('wrong-password');
    await page.getByRole('button', { name: 'Unlock' }).click();
    await page.getByText(/incorrect|failed|decrypt/i).waitFor({ timeout: 5_000 });

    await page.getByPlaceholder('Enter vault password').fill('correct-horse-99');
    await page.getByRole('button', { name: 'Unlock' }).click();
    await page.getByText('Bitcoin', { exact: true }).waitFor({ timeout: 5_000 });

    assert(pageErrors.length === 0, `Uncaught popup errors: ${pageErrors.join('; ')}`);
    console.log(`PASS: MV3 extension E2E verified on chrome-extension://${extensionId}/popup.html`);
  } finally {
    await context.close();
    rmSync(userDataDir, { recursive: true, force: true });
  }
}

void run().catch((err) => {
  console.error(err);
  process.exit(1);
});
