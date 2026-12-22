import type { Page } from '@playwright/test';

/**
 * Starts the test as a visitor who already tracks the synthetic Bitcoin demo
 * wallet, so `/` is the portfolio workspace and not a first-visit page. The
 * address is the app's own demo address: no network is asked about it.
 */
export async function storeDemoWallet(page: Page): Promise<void> {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('stored-wallets-seeded')) return;
    const id = '5b0f6a52-6f0e-4c58-9d0b-3a1f0d6f7c01';
    localStorage.setItem(
      'stackr-wallets',
      JSON.stringify({
        version: 1,
        state: {
          wallets: [
            {
              id,
              label: 'Demo · Bitcoin Vault',
              chain: 'btc',
              address: 'bc1qdemo0000000000000000000000000000000001',
              createdAt: '2026-01-01T00:00:00.000Z',
            },
          ],
          demoIds: [id],
        },
      })
    );
    sessionStorage.setItem('stored-wallets-seeded', '1');
  });
}
