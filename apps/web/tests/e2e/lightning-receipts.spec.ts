import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

test('Lightning receipts import the demo locally and never confuse payment with delivery', async ({
  page,
}) => {
  const localMarker = 'Demo receipt unique to this test';
  const unexpectedUploads: string[] = [];
  page.on('request', request => {
    if (
      request.postData()?.includes(localMarker) ||
      request.url().includes(encodeURI(localMarker))
    ) {
      unexpectedUploads.push(request.url());
    }
  });

  await page.goto('/labs/lightning');
  await expect(page.getByRole('heading', { name: 'Lightning receipts' })).toBeVisible();
  await page.getByRole('button', { name: 'Load simulated examples' }).click();
  await expect(page.getByText('Payment unconfirmed')).toBeVisible();
  await expect(page.getByText('Pending', { exact: true })).toBeVisible();
  await expect(page.getByText('Incoming', { exact: true })).toBeVisible();
  await expect(page.getByText('Not reported', { exact: true })).toHaveCount(3);

  const input = page.getByLabel('Import a Lightning receipt file');
  const list = page.getByRole('list', { name: 'Lightning receipts' });
  await input.setInputFiles(
    fileURLToPath(new URL('./fixtures/lightning-demo-receipt.json', import.meta.url)),
  );
  await expect(list.getByText('Simulated L402 purchase: Bitcoin fee quote')).toBeVisible();
  await expect(list.getByText('Settled')).toBeVisible();
  await expect(list.getByText('21 sats', { exact: true })).toBeVisible();
  await expect(list.getByText('1 sat', { exact: true })).toBeVisible();

  const record = {
    id: 'public-demo-001',
    direction: 'sent',
    amountSats: 21,
    feeSats: 0,
    status: 'paid-no-result',
    timestamp: '2026-12-03T21:00:00.000Z',
    description: localMarker,
    simulated: true,
  };
  await input.setInputFiles({
    name: 'demo-receipt.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 1, receipts: [record] })),
  });
  await expect(list.getByText(localMarker)).toBeVisible();
  await expect(list.getByText('Paid, no result')).toBeVisible();
  await expect(list.getByText('Simulated')).toBeVisible();
  await expect(list.getByText('0 sats', { exact: true })).toBeVisible();
  await expect(page.getByText(/has not independently verified/)).toBeVisible();

  await input.setInputFiles({
    name: 'invalid.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{'),
  });
  await expect(
    page.getByRole('alert').filter({ hasText: 'This file is not valid JSON.' }),
  ).toBeVisible();
  await expect(list.getByText(localMarker)).toBeVisible();

  await page.reload();
  await expect(page.getByText('No receipts loaded.')).toBeVisible();
  await expect(page.getByText(localMarker)).toHaveCount(0);
  expect(unexpectedUploads).toEqual([]);
});
