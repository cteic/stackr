import { test as base, expect } from '@playwright/test';
import { PaymentActivityPage } from './payment-activity.page';

interface PaymentActivityFixtures {
  activity: PaymentActivityPage;
}

const test = base.extend<PaymentActivityFixtures>({
  activity: async ({ page, baseURL }, runFixture) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.route('**/*', route => {
      if (new URL(route.request().url()).origin === baseURL) return route.continue();
      return route.abort();
    });
    await runFixture(new PaymentActivityPage(page));
    expect(errors).toEqual([]);
  },
});

test('agent-payment-activity.feature: Inspect example payments without connecting a wallet', async ({
  activity,
}) => {
  await test.step('Given the person opens agent payment activity', () => activity.open());
  await test.step('When they load the example records', () => activity.loadExample());
  await test.step('Then they see spend separately from delivery outcomes', () =>
    activity.expectOutcomes());
  await activity.capture();
  await test.step('When they clear the records', () => activity.clearRecords());
  await test.step('Then the imported totals disappear', () => activity.expectEmpty());
});

test('agent-payment-activity.feature: Reject an export containing a payment secret', async ({
  activity,
}) => {
  await test.step('Given the person opens agent payment activity', () => activity.open());
  await test.step('When they import an export containing a preimage', () =>
    activity.importUnsafe());
  await test.step('Then the unsafe export is rejected without displaying its contents', () =>
    activity.expectRejection());
});
