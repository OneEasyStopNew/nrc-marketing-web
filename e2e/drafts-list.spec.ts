import { expect, test, type Page } from '@playwright/test';
import { lightTheme, signInAt } from './helpers';

/**
 * "Your drafts" on Create post (3 Dec 2026), in simulation mode with the placeholder drafts:
 * 10 a page with page numbers, a search, filters and an order, so the page stays short.
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const rows = (page: Page) => page.locator('[data-tour="draft-filters"]').locator('xpath=..').getByRole('listitem').filter({ has: page.getByRole('link') });

test('your drafts show 10 a page with page numbers, and the search narrows them', async ({ page }) => {
  await signInAt(page, '/marketing/create', 'creator');
  await expect(page.getByRole('heading', { name: 'Your drafts' })).toBeVisible();
  await expect(rows(page)).toHaveCount(10, { timeout: 15_000 });
  await expect(page.getByText(/^Showing 1–10 of \d[\d,]* drafts$/)).toBeVisible();

  // The second page: the next 10.
  const first = await rows(page).first().textContent();
  await page.locator('[data-tour="list-pager"]').getByRole('button', { name: /next/i }).click();
  await expect(page.getByText(/^Showing 11–20 of \d[\d,]* drafts$/)).toBeVisible();
  await expect(rows(page).first()).not.toHaveText(first ?? '');

  // The search goes back to page 1 and finds the one placeholder draft.
  await page.getByRole('searchbox', { name: 'Search drafts' }).fill('Placeholder brief 0042');
  await expect(rows(page)).toHaveCount(1, { timeout: 10_000 });
  await expect(rows(page).first()).toContainText('Placeholder brief 0042');
});
