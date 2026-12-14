import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { lightTheme, signInAt } from './helpers';

/**
 * Export on Dashboards (NRC-46) in simulation, on Dinesh's API PR #114 (NRC-45): one file of all
 * three reports, built in the background. The export id stays in the address, so coming back to
 * it finds the same export. Failures and the limit of 3 are in pages/insights/AnalyticsExport.test.tsx:
 * the simulation answers inside the page, so a browser test cannot make it fail.
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

/** Moves inside the app without a reload (a reload signs the fixture user out). */
async function goTo(page: Page, path: string) {
  await page.evaluate((p) => { window.history.pushState({}, '', p); window.dispatchEvent(new PopStateEvent('popstate')); }, path);
}
const NOVEMBER = '/marketing/insights?from=2026-11-01&to=2026-11-30';
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Export dashboards' });

test('an administrator exports November as CSV, waits for it and downloads it', async ({ page }) => {
  await signInAt(page, '/marketing/insights', 'admin');
  await goTo(page, NOVEMBER);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(dialog(page)).toContainText('All three reports for 2026-11-01 to 2026-11-30, all studies.');
  await page.getByRole('button', { name: 'Start export' }).click();
  await expect(page).toHaveURL(/[?&]export=[\w-]+/);
  await expect(dialog(page).getByText('Ready', { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(dialog(page)).toContainText('2026-11-01 to 2026-11-30');
  await expect(dialog(page)).toContainText('Kept until');
  const download = page.waitForEvent('download');
  await dialog(page).getByRole('button', { name: 'Download' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('nrc-analytics-2026-11-01-to-2026-11-30.csv');
  const text = await readFile(await file.path(), 'utf8');
  expect(text.split('\r\n')[0]).toBe('report,section,item,metric,value');
  // The short-lived link never reaches the address.
  expect(page.url()).not.toContain('data:');
});

test('coming back to the page finds the same export', async ({ page }) => {
  await signInAt(page, '/marketing/insights', 'admin');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('radio', { name: 'JSON' }).click();
  await page.getByRole('button', { name: 'Start export' }).click();
  await expect(page).toHaveURL(/[?&]export=[\w-]+/);
  const address = new URL(page.url());
  await dialog(page).locator('button', { hasText: /^Close$/ }).click(); // the footer button, not the X
  await goTo(page, '/marketing');
  await goTo(page, address.pathname + address.search);
  await expect(page.getByRole('button', { name: /^Export: (preparing|ready)$/ })).toBeVisible();
  await page.getByRole('button', { name: /^Export: / }).click();
  await expect(dialog(page).getByText('Ready', { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(dialog(page)).toContainText('JSON');
});
