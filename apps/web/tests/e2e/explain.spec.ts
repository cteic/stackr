import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

/**
 * /labs/explain. The decoder's files are gitignored and CI does not have them,
 * so the first test forces the "absent" state on every run, and the decode
 * tests run only where `pnpm explain:decoder <tarball>` installed the files.
 */
const DECODER_PRESENT = existsSync(
  fileURLToPath(new URL('../../public/wasm/btc-hrt/go-wasm.json', import.meta.url)),
);

/**
 * A hand-built transaction: one P2PKH output to 16L5yRNPTuciSgXGHqYwn9N6NeoKqopAu
 * and one OP_RETURN whose text hides a right-to-left override. It is never
 * signed or broadcast.
 */
const CRAFTED_TX =
  '0200000001aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa0000000000ffffffff0250c30000000000001976a9140102030405060708090a0b0c0d0e0f101112131488ac0000000000000000156a13526566756e6420e280ae656d616e2072756f7900000000';

/** A saved wallet that starts and ends like the crafted output but is not it. */
const LOOKALIKE_WALLET = {
  id: '00000000-0000-4000-8000-000000000001',
  label: 'Cold storage',
  chain: 'btc',
  address: '16L5ykkkkkkkkkkkkkkkkkkkkkkkkopAu',
  createdAt: '2026-12-08T00:00:00.000Z',
};

test('says the decoder is unavailable when its files are absent', async ({ page }) => {
  await page.route('**/wasm/btc-hrt/go-wasm.json', route => route.fulfill({ status: 404 }));
  await page.goto('/labs/explain');

  await expect(page.getByRole('heading', { name: 'Explain', level: 1 })).toBeVisible();
  await expect(page.getByTestId('explain-unavailable')).toContainText(
    'The decoder is not available on this site yet.',
  );
  await expect(page.getByRole('button', { name: 'Explain', exact: true })).toBeDisabled();
});

test.describe('with the decoder installed', () => {
  test.skip(!DECODER_PRESENT, 'Install the decoder with pnpm explain:decoder <tarball>.');

  test('explains a BOLT 11 test vector and announces the headline', async ({ page }) => {
    await page.goto('/labs/explain');
    const example = page.getByRole('button', { name: /1 cup coffee/ });
    await expect(example).toBeEnabled({ timeout: 30_000 });
    await example.click();

    const headline = 'Pay 250,000 sats to 03e715...d9ad for “1 cup coffee”. Expired 1 Jun 2017.';
    await expect(page.getByTestId('explain-headline')).toHaveText(headline);
    await expect(page.getByTestId('explain-announcer')).toHaveText(headline);
    await expect(page.getByText('Raw JSON')).toBeVisible();
  });

  test('flags hidden characters and an output that imitates a saved wallet', async ({ page }) => {
    await page.addInitScript(wallet => {
      localStorage.setItem(
        'stackr-wallets',
        JSON.stringify({ state: { wallets: [wallet] }, version: 1 }),
      );
    }, LOOKALIKE_WALLET);
    await page.goto('/labs/explain');
    await expect(page.getByRole('button', { name: 'Explain', exact: true })).toBeEnabled({
      timeout: 30_000,
    });

    await page.getByLabel('Lightning invoice or raw transaction hex').fill(CRAFTED_TX);
    await page.getByLabel('Lightning invoice or raw transaction hex').press('Enter');

    const warnings = page.getByTestId('explain-warning');
    await expect(warnings).toHaveCount(2);
    await expect(warnings.first()).toContainText('Output 0 imitates your address');
    await expect(warnings.nth(1)).toContainText('1 hidden character');
    await expect(page.getByText('Look-alike of Cold storage')).toBeVisible();
    await expect(page.getByLabel(/hidden character U\+202E/)).toHaveText('[U+202E]');
    await expect(page.getByTestId('explain-announcer')).toContainText('2 warnings below.');
  });
});
