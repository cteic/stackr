import { test as base, expect } from '@playwright/test';
import { PaymentActivityPage } from './payment-activity.page';
import { exampleRecords } from '../../src/app/labs/payments/example-records';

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

test('agent-payment-activity.feature: Track newly recorded payments automatically', async ({
  activity,
  page,
}) => {
  let reads = 0;
  const first = exampleRecords[0];
  if (!first) throw new Error('Missing payment fixture.');
  await page.route('**/api/payment-activity', route => {
    reads += 1;
    const records = [
      { ...first, model: null, agentId: null, feeMsat: '0', requestStatus: 'succeeded' },
    ];
    if (reads > 1)
      records.push({
        ...records[0],
        ...first,
        id: 'second',
        model: null,
        agentId: null,
        feeMsat: '0',
        requestStatus: 'succeeded',
        paymentHash: 'b'.repeat(64),
      });
    return route.fulfill({
      json: {
        version: 1,
        network: 'regtest',
        observedAt: new Date().toISOString(),
        omitted: 0,
        truncated: false,
        records,
      },
    });
  });
  await test.step('Given the person opens agent payment activity', () => activity.open());
  await test.step('When they connect local lnget', () => activity.connectLnget());
  await test.step('Then the recorded payment appears', () => activity.expectLiveSpend('100 sats'));
  await test.step('Then a new payment appears without refreshing the page', () =>
    activity.expectLiveSpend('200 sats'));
  await test.step('When they clear the records', () => activity.clearRecords());
  await test.step('Then automatic tracking is disconnected', () => activity.expectDisconnected());
});

test('agent-payment-activity.feature: Show recorded agent and model spend alongside unknown payments', async ({
  activity,
  page,
}) => {
  const first = exampleRecords[0];
  if (!first) throw new Error('Missing payment fixture.');
  await page.route('**/api/payment-activity', route =>
    route.fulfill({
      json: {
        version: 1,
        network: 'regtest',
        observedAt: new Date().toISOString(),
        omitted: 0,
        truncated: false,
        records: [
          { ...first, model: 'ollama/qwen3.5:9b-q8_0', agentId: 'quote-agent', feeMsat: '0' },
          {
            ...first,
            id: 'legacy',
            paymentHash: 'b'.repeat(64),
            model: null,
            agentId: null,
            amountMsat: '200000',
            feeMsat: '0',
          },
        ],
      },
    }),
  );
  await test.step('Given recorded and unattributed payments', () => activity.open());
  await test.step('When local tracking connects', () => activity.connectLnget());
  await test.step('Then costs retain their recorded identities', () =>
    activity.expectAttribution());
  await activity.expectLiveSpend('300 sats');
});
