import { expect, test, type Page } from '@playwright/test';
import { lightTheme, seen, signInAt } from './helpers';

/**
 * Fixing step by step on the validation results page (3 Dec 2026), in simulation mode: the tabs
 * in the order a post is written with parts not given at the end, the way back to generate the
 * image once the text passed, and "Validate the image" opening the results on the Image tab.
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const brief = (page: Page) => page.getByRole('textbox', { name: /^Brief/ });
const caption = (page: Page) => page.getByRole('textbox', { name: /^Caption/ });
const tabs = (page: Page) => page.getByRole('group', { name: 'Checks of this version' }).getByRole('checkbox');

async function newDraft(page: Page) {
  await signInAt(page, '/marketing/create', 'creator');
  await brief(page).fill('Placeholder brief for a fix flow test, long enough to be assessed by the placeholder rules.');
  await page.getByRole('button', { name: 'Create draft' }).click();
  await expect(page).toHaveURL(/\/marketing\/create\/[^/]+$/, { timeout: 15_000 });
}

test('the tabs follow the order a post is written, with the parts not given at the end', async ({ page }) => {
  await newDraft(page);
  await caption(page).fill('Placeholder caption for the study.');
  await expect(page.getByRole('status').filter({ hasText: 'Saved · version 2' })).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Validate version 2' }).click();
  await expect(seen(page, 'Finished', { exact: true })).toBeVisible({ timeout: 15_000 });
  const names = await tabs(page).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? e.textContent ?? ''));
  // Parts not given (no text on the image, no image yet) no longer show as cards at all.
  expect(names.map((n) => n.split(':')[0])).toEqual(['Brief', 'Caption']);
  await expect(page.getByRole('checkbox', { name: /^Text on the image:/ })).toHaveCount(0);
});

test('once the text passed, the page leads back to generate the image, and the image is validated on its own tab', async ({ page }) => {
  await newDraft(page);
  await page.getByRole('button', { name: 'Validate version 1' }).click();
  await expect(page.getByRole('checkbox', { name: 'Brief: Passed checks' })).toHaveCount(1, { timeout: 15_000 });

  // No findings: no empty Findings column; when it passed, the summary sits beside the Checks card
  // (side by side, 14 Dec 2026), and still says what no findings means.
  await expect(page.locator('[data-tour="findings"]')).toHaveCount(0);
  await expect(seen(page, 'No findings were reported.', { exact: false }).first()).toBeVisible();
  const summary = (await page.locator('[data-tour="result-summary"]').boundingBox())!;
  const row = (await page.getByRole('group', { name: 'Checks of this version' }).boundingBox())!;
  const checksTitle = (await page.getByText('Checks', { exact: true }).first().boundingBox())!;
  expect(summary.x + summary.width).toBeLessThanOrEqual(checksTitle.x);
  expect(summary.width).toBeGreaterThan(row.width * 0.4);

  await page.getByRole('link', { name: 'Go back and generate image' }).click();
  await expect(page).toHaveURL(/\/marketing\/create\/[^/]+$/);
  await page.getByRole('radio', { name: 'No text', exact: true }).check();
  await page.getByRole('button', { name: 'Generate image' }).click();
  await expect(seen(page, 'Image ready')).toBeVisible({ timeout: 20_000 });

  await page.getByRole('button', { name: 'Validate the image' }).click();
  await expect(page).toHaveURL(/\/checks\/.+tab=image/);
  await expect(page.getByRole('checkbox', { name: /^Image: / })).toBeChecked();
  // With the image made, the way back to generate is gone.
  await expect(page.getByRole('link', { name: 'Go back and generate image' })).toHaveCount(0);
});
