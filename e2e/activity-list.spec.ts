import { expect, test, type Page } from '@playwright/test';
import { lightTheme, signInAt } from './helpers';

/**
 * Recent activity on Home (3 Dec 2026), in simulation mode: 10 a page with page numbers,
 * a search and an order, answered by POST /activity/search (docs/contracts/workspace.md).
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const rows = (page: Page) => page.getByRole('list', { name: 'Recent activity' }).getByRole('listitem');
const pager = (page: Page) => page.locator('[data-tour="activity-filters"]').locator('xpath=..').locator('[data-tour="list-pager"]');

test('recent activity shows 10 a page with page numbers, and can be searched and turned around', async ({ page }) => {
  await signInAt(page, '/marketing', 'admin');
  await expect(rows(page)).toHaveCount(10, { timeout: 15_000 });
  await expect(pager(page).getByText(/^Showing 1–10 of \d+ changes$/)).toBeVisible();

  await pager(page).getByRole('button', { name: /next/i }).click();
  await expect(pager(page).getByText(/^Showing 11–20 of \d+ changes$/)).toBeVisible();

  await page.getByRole('searchbox', { name: 'Search activity' }).fill('sim-cr-b0007');
  await expect(rows(page)).toHaveCount(1, { timeout: 10_000 });
  await expect(rows(page).first()).toContainText('sim-cr-b0007');

  await page.getByRole('searchbox', { name: 'Search activity' }).fill('');
  // On a phone the other filters sit behind "Filters".
  const more = page.locator('[data-tour="activity-filters"]').getByRole('button', { name: /^Filters/ });
  if (await more.isVisible()) await more.click();
  await page.getByRole('combobox', { name: 'Order' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('option', { name: 'Oldest first' }).click();
  // The oldest placeholder change (40 × 18 hours before 31 Oct) comes first.
  await expect(rows(page).first()).toContainText('sim-cr-b0040', { timeout: 10_000 });
});
