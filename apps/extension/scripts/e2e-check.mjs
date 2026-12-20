import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Real unpacked MV3 browser extension E2E runner.
 *
 * Loads the development build (`apps/extension/dist-dev`, which also runs on
 * http://127.0.0.1) into a real Chromium profile,
 * discovers the live extension service worker ID, opens `popup.html`, and
 * exercises vault creation, recovery phrase backup, 5-chain account derivation,
 * QR display, Activity filtering, Send validation, and Lock/Unlock end to end.
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const distDir = resolve(root, 'dist-dev');
const requireFromWeb = createRequire(resolve(root, '../web/package.json'));
const { chromium } = requireFromWeb('@playwright/test');
const userDataDir = mkdtempSync(resolve(tmpdir(), 'stackr-ext-e2e-'));

/**
 * Browser to run: `STACKR_E2E_CHROMIUM` (or Playwright's own
 * `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`) when set, else Playwright's bundled
 * Chromium. Run `pnpm --filter @stackr/web exec playwright install chromium`
 * once if it is missing.
 */
function resolveChromiumExecutable() {
  const fromEnv =
    process.env.STACKR_E2E_CHROMIUM ?? process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  if (fromEnv) return fromEnv;
  return undefined;
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Extension E2E assertion failed: ${message}`);
  }
}

function startTestDappServer() {
  const html = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Stackr Extension Provider E2E</title>
    <script>
      window.__atDocumentStart = {
        ethereum: Boolean(window.ethereum) && window.ethereum.isStackr === true,
        btc: Boolean(window.btc) && window.btc.isStackr === true,
        solana:
          Boolean(window.phantom) &&
          Boolean(window.phantom.solana) &&
          window.phantom.solana.isStackr === true &&
          Boolean(window.stackr) &&
          Boolean(window.stackr.solana),
      };
    </script>
    <script>
      window.__eip6963Announcements = [];
      window.addEventListener('eip6963:announceProvider', function (event) {
        if (event && event.detail && event.detail.info) {
          window.__eip6963Announcements.push({
            uuid: event.detail.info.uuid,
            name: event.detail.info.name,
            icon: event.detail.info.icon,
            rdns: event.detail.info.rdns,
            provider: event.detail.provider,
          });
        }
      });
    </script>
  </head>
  <body><h1>Stackr Provider E2E</h1></body>
</html>`;

  const server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(html);
  });

  return new Promise((resolvePromise, rejectPromise) => {
    server.once('error', rejectPromise);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        rejectPromise(new Error('Failed to bind ephemeral port on 127.0.0.1'));
        return;
      }
      resolvePromise({
        url: `http://127.0.0.1:${address.port}/`,
        close: () =>
          new Promise((done) => {
            server.close(() => done());
          }),
      });
    });
  });
}

async function run() {
  const executablePath = resolveChromiumExecutable();
  const dappServer = await startTestDappServer();
  if (!existsSync(resolve(distDir, 'manifest.json'))) {
    throw new Error('Build the dev extension first: pnpm --filter @stackr/extension build:dev');
  }
  // The full Chromium build runs extensions in headless mode; the headless
  // shell does not. STACKR_E2E_HEADED=1 shows the window.
  const context = await chromium.launchPersistentContext(userDataDir, {
    ...(executablePath ? { executablePath } : { channel: 'chromium' }),
    headless: process.env.STACKR_E2E_HEADED !== '1',
    args: [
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

    // Local storage holds the vault and site grants: this browser must keep
    // it away from content scripts.
    const localRestricted = await worker.evaluate(() =>
      chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }).then(
        () => true,
        () => false
      )
    );
    assert(localRestricted, 'chrome.storage.local.setAccessLevel(TRUSTED_CONTEXTS) failed');

    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // Every page, the prompt window included, stays off the real network.
    await context.route('https://**/*', (route) =>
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
    await page.getByText('Incorrect vault password', { exact: true }).waitFor({ timeout: 5_000 });

    await page.getByPlaceholder('Enter vault password').fill('correct-horse-99');
    await page.getByRole('button', { name: 'Unlock' }).click();
    await page.getByText('Bitcoin', { exact: true }).waitFor({ timeout: 5_000 });

    assert(pageErrors.length === 0, `Uncaught popup errors: ${pageErrors.join('; ')}`);

    // Verify MAIN-world multi-chain provider injection on a local dApp page.
    const dappPage = await context.newPage();
    const dappPageErrors = [];
    dappPage.on('pageerror', (err) => dappPageErrors.push(err.message));

    await dappPage.goto(dappServer.url, { waitUntil: 'load' });
    await dappPage.waitForFunction(() => Boolean(window.stackr), { timeout: 10_000 });

    // The first inline script in <head> already sees the providers: they are
    // installed at document_start, before any page script runs.
    const atDocumentStart = await dappPage.evaluate(() => window.__atDocumentStart);
    assert(
      atDocumentStart.ethereum && atDocumentStart.btc && atDocumentStart.solana,
      `Expected window.ethereum, window.btc and the Solana providers before page scripts, got ${JSON.stringify(atDocumentStart)}`
    );

    // No extension file is web-accessible, so a site cannot fetch one to
    // detect that Stackr is installed.
    const inpageFetch = await dappPage.evaluate(async (url) => {
      try {
        const response = await fetch(url);
        return `loaded ${response.status}`;
      } catch {
        return 'blocked';
      }
    }, `chrome-extension://${extensionId}/inpage.js`);
    assert(
      inpageFetch === 'blocked',
      `Expected fetching inpage.js from a page to fail, got ${inpageFetch}`
    );

    const providerCheck = await dappPage.evaluate(async () => {
      window.dispatchEvent(new Event('eip6963:requestProvider'));
      const announcements = Array.isArray(window.__eip6963Announcements)
        ? window.__eip6963Announcements
        : [];
      const stackrAnnouncement = announcements.find((item) => item.rdns === 'ie.stackr.wallet');
      const chainId = await window.stackr.ethereum.request({ method: 'eth_chainId' });

      return {
        announcementCount: announcements.length,
        hasStackrEip6963: Boolean(stackrAnnouncement),
        eip6963Name: stackrAnnouncement ? stackrAnnouncement.name : null,
        eip6963IconIsBase64Svg: stackrAnnouncement
          ? String(stackrAnnouncement.icon).startsWith('data:image/svg+xml;base64,')
          : false,
        eip6963ProviderMatches: stackrAnnouncement
          ? stackrAnnouncement.provider === window.stackr.ethereum
          : false,
        hasEthereum:
          Boolean(window.stackr.ethereum) &&
          window.stackr.ethereum.isStackr === true &&
          typeof window.stackr.ethereum.request === 'function' &&
          window.ethereum === window.stackr.ethereum,
        hasLeather:
          Boolean(window.stackr.leather) &&
          window.stackr.leather.isStackr === true &&
          typeof window.stackr.leather.request === 'function' &&
          window.LeatherProvider === window.stackr.leather &&
          window.btc === window.stackr.leather &&
          window.StacksProvider === window.stackr.leather,
        hasStackrNativeProviders:
          Boolean(window.stackr.btc) &&
          window.stackr.btc.isStackr === true &&
          typeof window.stackr.btc.request === 'function' &&
          window.stackr.btc !== window.stackr.leather &&
          Boolean(window.stackr.stacks) &&
          window.stackr.stacks.isStackr === true &&
          typeof window.stackr.stacks.request === 'function' &&
          window.stackr.stacks !== window.stackr.leather &&
          Boolean(window.stackr.solana) &&
          window.stackr.solana.isStackr === true &&
          typeof window.stackr.solana.getAddress === 'function' &&
          typeof window.stackr.solana.signMessage === 'function',
        hasSolana:
          Boolean(window.phantom) &&
          Boolean(window.phantom.solana) &&
          window.phantom.solana.isStackr === true &&
          window.phantom.solana.isPhantom === false &&
          window.phantom.solana.isConnected === false &&
          window.phantom.solana.publicKey === null &&
          typeof window.phantom.solana.connect === 'function' &&
          typeof window.phantom.solana.disconnect === 'function' &&
          typeof window.phantom.solana.signMessage === 'function' &&
          typeof window.phantom.solana.signTransaction === 'function' &&
          typeof window.phantom.solana.on === 'function' &&
          typeof window.phantom.solana.off === 'function',
        chainId,
      };
    });

    assert(
      providerCheck.hasStackrEip6963,
      `Expected eip6963:announceProvider with rdns 'ie.stackr.wallet' (got ${providerCheck.announcementCount} announcements)`
    );
    assert(
      providerCheck.eip6963Name === 'Stackr Wallet',
      `Unexpected EIP-6963 name: ${providerCheck.eip6963Name}`
    );
    assert(providerCheck.eip6963IconIsBase64Svg, 'Expected base64 SVG data URI for EIP-6963 icon');
    assert(
      providerCheck.eip6963ProviderMatches,
      'Expected EIP-6963 provider to match window.stackr.ethereum'
    );
    assert(providerCheck.hasEthereum, 'Expected window.stackr.ethereum and window.ethereum');
    assert(
      providerCheck.hasLeather,
      'Expected window.stackr.leather, window.LeatherProvider, window.btc, and window.StacksProvider'
    );
    assert(
      providerCheck.hasStackrNativeProviders,
      'Expected preserved window.stackr.btc, window.stackr.stacks, and window.stackr.solana contracts'
    );
    assert(providerCheck.hasSolana, 'Expected Phantom-compatible window.phantom.solana');
    assert(
      providerCheck.chainId === '0x1',
      `Expected live MV3 eth_chainId roundtrip to return '0x1', got ${String(providerCheck.chainId)}`
    );
    // An unconnected site cannot ask for a signature: 4100 unauthorized.
    const unconnectedSign = await dappPage.evaluate(async () => {
      try {
        await window.stackr.ethereum.request({
          method: 'personal_sign',
          params: ['0x68656c6c6f', '0x0000000000000000000000000000000000000000'],
        });
        return { code: null };
      } catch (err) {
        return { code: err.code, message: err.message };
      }
    });
    assert(
      unconnectedSign.code === 4100,
      `Expected unconnected personal_sign to reject with 4100, got ${JSON.stringify(unconnectedSign)}`
    );

    async function connectAndAnswer(button) {
      const promptOpened = context.waitForEvent('page', {
        predicate: (candidate) => candidate.url().includes('popup.html'),
        timeout: 10_000,
      });
      await dappPage.evaluate(() => {
        window.__connect = window.stackr.ethereum.request({ method: 'eth_requestAccounts' }).then(
          (accounts) => ({ ok: true, accounts }),
          (err) => ({ ok: false, code: err.code, message: err.message })
        );
      });
      const prompt = await promptOpened;
      await prompt.getByRole('button', { name: button, exact: true }).click({ timeout: 10_000 });
      return dappPage.evaluate(() => window.__connect);
    }

    // Connect, then Reject in the prompt window: 4001 user rejected.
    const rejected = await connectAndAnswer('Reject');
    assert(
      rejected.ok === false && rejected.code === 4001,
      `Expected rejected connect to return 4001, got ${JSON.stringify(rejected)}`
    );

    const approved = await connectAndAnswer('Approve');
    assert(
      approved.ok === true && approved.accounts.length === 1,
      `Expected approved connect to return one account, got ${JSON.stringify(approved)}`
    );
    const connectedAccounts = await dappPage.evaluate(() =>
      window.stackr.ethereum.request({ method: 'eth_accounts' })
    );
    assert(
      connectedAccounts.length === 1 && connectedAccounts[0] === approved.accounts[0],
      `Expected eth_accounts to return the approved account, got ${JSON.stringify(connectedAccounts)}`
    );

    await dappPage.evaluate(() => {
      window.__accountsChanged = [];
      window.stackr.ethereum.on('accountsChanged', (accounts) =>
        window.__accountsChanged.push(accounts)
      );
    });

    // A locked wallet shares no accounts, even with a connected site.
    await page.bringToFront();
    await page.getByRole('button', { name: 'Lock' }).click();
    await page.getByText('Unlock Stackr Wallet').waitFor({ timeout: 5_000 });
    // The worker tells the connected tab, so the page drops its accounts.
    await dappPage.waitForFunction(
      () => window.__accountsChanged.some((accounts) => accounts.length === 0),
      undefined,
      { timeout: 5_000 }
    );
    const lockedAccounts = await dappPage.evaluate(() =>
      window.stackr.ethereum.request({ method: 'eth_accounts' })
    );
    assert(
      Array.isArray(lockedAccounts) && lockedAccounts.length === 0,
      `Expected locked eth_accounts to return [], got ${JSON.stringify(lockedAccounts)}`
    );

    assert(dappPageErrors.length === 0, `Uncaught dApp page errors: ${dappPageErrors.join('; ')}`);

    console.log(
      `PASS: MV3 extension E2E verified on chrome-extension://${extensionId}/popup.html and ${dappServer.url}`
    );
  } finally {
    await context.close();
    await dappServer.close();
    rmSync(userDataDir, { recursive: true, force: true });
  }
}

void run().catch((err) => {
  console.error(err);
  process.exit(1);
});
