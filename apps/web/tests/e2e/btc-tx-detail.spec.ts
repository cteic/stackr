import { expect, test, type Page } from '@playwright/test';

const TXID = '540dc188aade3a05e385d73ba750177cd61783df09f24fd962957c2633c040ed';
const SENDER = 'bc1qgstp56wymznm97rq3wunts029m34fgaf29rm4f';
const ME = 'bc1q86pk0d43vatt8hzcrj265spxk4khxutrzyg72x';

const ESPLORA_TX = {
  txid: TXID,
  version: 2,
  locktime: 0,
  size: 223,
  weight: 562,
  fee: 300,
  vin: [
    {
      txid: '9bf5ca21f3ce0081286198f4f49bf821c98cbd0748815c753bd0302b11cb79e6',
      vout: 1,
      prevout: { scriptpubkey_type: 'v0_p2wpkh', scriptpubkey_address: SENDER, value: 31_105_307 },
      witness: ['3045', '03e8'],
      is_coinbase: false,
      sequence: 4_294_967_295,
    },
  ],
  vout: [
    { scriptpubkey_type: 'v0_p2wpkh', scriptpubkey_address: ME, value: 57_300 },
    { scriptpubkey_type: 'v0_p2wpkh', scriptpubkey_address: SENDER, value: 31_047_707 },
  ],
  status: {
    confirmed: true,
    block_height: 937_462,
    block_hash: '00000000000000000000489f7e8a727a576767e20bb3b7b67eedf51fcaab5401',
    block_time: 1_771_541_848,
  },
};

/** Serve every Blockstream call from fixtures so the test never touches mainnet. */
async function mockEsplora(page: Page) {
  await page.route('https://blockstream.info/api/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api', '');
    if (path === `/address/${ME}/txs`) return route.fulfill({ json: [ESPLORA_TX] });
    if (path === `/address/${ME}`) {
      return route.fulfill({
        json: {
          chain_stats: { funded_txo_sum: 57_300, spent_txo_sum: 0 },
          mempool_stats: { funded_txo_sum: 0, spent_txo_sum: 0 },
        },
      });
    }
    if (path === `/tx/${TXID}`) return route.fulfill({ json: ESPLORA_TX });
    if (path === '/blocks/tip/height') return route.fulfill({ body: '937471' });
    return route.fulfill({ status: 404, body: 'not mocked' });
  });
}

test('a Bitcoin activity row opens the in-app transaction page', async ({ page, browserName }) => {
  test.slow();
  await mockEsplora(page);
  await page.goto('/wallet/add');
  // WebKit can take the input before React hydrates the form, and the form then
  // submits empty state and stays put. Clear, fill and submit again until it
  // leaves: React ignores a fill that does not change the value it last saw.
  await expect(async () => {
    for (const { name, value } of [
      { name: 'Label', value: 'Watched wallet' },
      { name: 'Address', value: ME },
    ]) {
      const field = page.getByRole('textbox', { name });
      await field.clear();
      await field.fill(value);
    }
    await page.getByRole('button', { name: 'Add Wallet' }).click();
    await expect(page).not.toHaveURL(/\/wallet\/add/, { timeout: 5_000 });
  }).toPass({ timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'Recent activity' })).toBeVisible();

  const row = page.getByRole('link', { name: /Received/ }).first();
  await expect(row).toBeVisible();
  const before = await row.evaluate((element) => getComputedStyle(element).boxShadow);
  // Navigate with the keyboard rather than asserting the CSS class.
  // WebKit on macOS, like Safari by default, tabs past links. Option+Tab
  // reaches them, as it does for a Safari user.
  const nextFocus = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
  for (let step = 0; step < 60; step++) {
    await page.keyboard.press(nextFocus);
    if (await row.evaluate((element) => document.activeElement === element)) break;
  }
  await expect(row).toBeFocused();
  await expect
    .poll(() => row.evaluate((element) => getComputedStyle(element).boxShadow))
    .not.toBe(before);
  await expect
    .poll(() => row.evaluate((element) => getComputedStyle(element).boxShadow))
    .not.toBe('none');
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL(new RegExp(`/tx/btc/${TXID}$`), { timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'Bitcoin transaction' })).toBeVisible();
  await expect(page.getByText('Confirmed', { exact: true })).toBeVisible();
  await expect(page.getByText('2.13 sat/vB')).toBeVisible();
  await expect(page.getByText('+0.00057300 BTC')).toBeVisible();
  await expect(page.getByRole('link', { name: 'View on mempool.space' })).toHaveAttribute(
    'href',
    `https://mempool.space/tx/${TXID}`
  );
});
