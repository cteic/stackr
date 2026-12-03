import { expect, type Locator, type Page } from '@playwright/test';

export class PaymentActivityPage {
  readonly example: Locator;
  readonly clear: Locator;
  readonly importFile: Locator;
  readonly spend: Locator;
  readonly alert: Locator;

  constructor(private readonly page: Page) {
    this.example = page.getByRole('button', { name: 'Load example records' });
    this.clear = page.getByRole('button', { name: 'Clear records' });
    this.importFile = page.getByLabel('Import payment records');
    this.spend = page
      .getByRole('region', { name: 'Payment summary' })
      .getByText('151 sats', { exact: true });
    this.alert = page.getByRole('alert', { name: 'Payment import error' });
  }

  async open(): Promise<void> {
    await this.page.goto('/labs/payments');
    await this.page.addStyleTag({
      content: '* { animation: none !important; transition: none !important; }',
    });
    await expect(this.page.getByRole('heading', { name: 'Agent payment activity' })).toBeVisible();
  }

  async loadExample(): Promise<void> {
    await this.example.click();
  }
  async clearRecords(): Promise<void> {
    await this.clear.click();
  }

  async expectOutcomes(): Promise<void> {
    await expect(this.spend).toBeVisible();
    await expect(this.page.getByText('failed', { exact: true })).toBeVisible();
    await expect(this.page.getByText('Paid but failed', { exact: true })).toBeVisible();
    await expect(this.page.getByText('Example records · regtest · no real payments')).toBeVisible();
    await expect(this.page.getByRole('heading', { name: 'Spend by model' })).toBeVisible();
  }

  async expectEmpty(): Promise<void> {
    await expect(this.spend).toHaveCount(0);
  }

  async importUnsafe(): Promise<void> {
    await this.importFile.setInputFiles({
      name: 'unsafe.json',
      mimeType: 'application/json',
      buffer: Buffer.from('[{"preimage":"secret-do-not-display"}]'),
    });
  }

  async expectRejection(): Promise<void> {
    await expect(this.alert).toContainText('documented payment fields');
    await expect(this.page.getByText(/secret-do-not-display/)).toHaveCount(0);
    await expect(this.page.getByText('Reported spend')).toHaveCount(0);
  }

  async connectLnget(): Promise<void> {
    await this.page.getByRole('button', { name: 'Connect local lnget' }).click();
  }

  async expectLiveSpend(amount: string): Promise<void> {
    await expect(
      this.page.getByRole('region', { name: 'Payment summary' }).getByText(amount, { exact: true }),
    ).toBeVisible();
    await expect(this.page.getByText('lnget payments · regtest · test funds')).toBeVisible();
  }

  async expectAttribution(): Promise<void> {
    const models = this.page.getByRole('region', { name: 'Spend by model' });
    await expect(models.getByText('ollama/qwen3.5:9b-q8_0', { exact: true })).toBeVisible();
    await expect(models.getByText('100 sats', { exact: false })).toBeVisible();
    await expect(models.getByText('Unknown model', { exact: true })).toBeVisible();
    const agents = this.page.getByRole('region', { name: 'Spend by agent' });
    await expect(agents.getByText('quote-agent', { exact: true })).toBeVisible();
    await expect(agents.getByText('Unknown agent', { exact: true })).toBeVisible();
    await expect(agents.getByText('100 sats', { exact: true })).toBeVisible();
  }

  async expectDisconnected(): Promise<void> {
    await expect(this.page.getByText('Watching local lnget payments')).toHaveCount(0);
  }

  async capture(): Promise<void> {
    await this.page.screenshot({ path: '/private/tmp/stackr-agent-payments.png', fullPage: true });
    await this.page.setViewportSize({ width: 375, height: 812 });
    await expect(this.example).toBeVisible();
    expect(
      await this.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await this.page.screenshot({
      path: '/private/tmp/stackr-agent-payments-mobile.png',
      fullPage: true,
    });
  }
}
