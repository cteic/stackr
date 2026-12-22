import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Waits until the app has attached to `locator`. The server sends the
 * first-visit landing as markup, and until the app attaches its buttons do
 * nothing, so a test that presses one straight after loading would race it.
 */
export async function expectInteractive(locator: Locator): Promise<void> {
  await expect
    .poll(() =>
      locator.evaluate((element) =>
        Object.keys(element).some((key) => key.startsWith('__reactProps'))
      )
    )
    .toBe(true);
}

/** Opens `/` as the first-visit landing and waits until its controls respond. */
export async function openLanding(page: Page): Promise<void> {
  await page.goto('/');
  await expectInteractive(page.getByRole('button', { name: /Agent lens/ }));
}

/** Presses "Load demo portfolio" once the app has attached to it. */
export async function loadDemoPortfolio(page: Page): Promise<void> {
  const button = page.getByRole('button', { name: 'Load demo portfolio' });
  await expectInteractive(button);
  await button.click();
}
