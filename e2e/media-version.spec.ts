import { expect, test } from '@playwright/test';
import { lightTheme, signInAt } from './helpers';

/**
 * An image in the media library opens the draft version it was made for (8 Dec 2026). Before,
 * the link went to the draft only, so the draft opened at its latest version and validation
 * showed that version's image instead of the one that was clicked.
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const DRAFT = 'sim-cr-0001';
const saveStatus = (page: import('@playwright/test').Page) => page.getByRole('status').filter({ hasText: /Saved|Saving|Unsaved/ });

test('an image of an older version opens that version with its own image, not the latest version', async ({ page }) => {
  // The seeded draft is on version 3 with its image; a new brief saves version 4.
  await signInAt(page, `/marketing/create/${DRAFT}`, 'creator');
  await page.getByRole('textbox', { name: /^Brief/ }).fill('A possible new option for adults, explained by the study team.');
  await expect(saveStatus(page)).toHaveText('Saved · version 4', { timeout: 10_000 });

  // Simulated drafts stay in this tab across page loads, so version 4 is still there.
  await signInAt(page, '/marketing/media', 'creator');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Media');
  await page.getByRole('searchbox', { name: 'Search this page' }).fill(DRAFT);
  // The tile is the clickable card; its "Open details" button only names it for screen readers.
  await page.getByRole('button', { name: /version 3\. Open details$/ }).locator('xpath=..').click();

  const from = page.getByRole('dialog').getByRole('link', { name: /version 3$/ });
  await expect(from).toHaveAttribute('href', `/marketing/create/${DRAFT}/versions/3`);
  await from.click();

  await expect(page).toHaveURL(new RegExp(`/marketing/create/${DRAFT}/versions/3$`));
  await expect(page.getByText(/^This is version 3, saved/).first()).toBeVisible();
  await expect(page.getByText(/The draft is now on version 4/).first()).toBeVisible();
  await expect(page.getByRole('img', { name: 'Image made for version 3' })).toBeVisible();

  await page.getByRole('link', { name: 'Open the latest version' }).click();
  await expect(page).toHaveURL(new RegExp(`/marketing/create/${DRAFT}$`));
  await expect(saveStatus(page)).toHaveText(/version 4/);
});
