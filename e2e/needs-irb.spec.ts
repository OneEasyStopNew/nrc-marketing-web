import { expect, test, type Page } from '@playwright/test';
import { auditLayout, lightTheme, seen, settle, signInAt } from './helpers';

/**
 * "Needs IRB" (NRC-66, on Firoz's API #121): a caption that names a listed product raises an
 * amber notice beside the check's result and on the review page. It never changes the result
 * and never blocks Approve. In the simulation the visibly fake word "Zorvelex" under the fake
 * rule SIM-IRB-01 raises it (mocks/validator.ts).
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const shoot = (page: Page, project: string, name: string) =>
  page.screenshot({ path: `e2e-results/needs-irb/${project}-${name}.png`, fullPage: true });

const FOUND = 'Found "Zorvelex" (rule SIM-IRB-01).';
/** One of the check cards on the results page, by its name (Brief, Caption or Image). */
const card = (page: Page, name: string) => page.getByRole('group', { name: 'Checks of this version' }).getByText(name, { exact: true });

test('a caption that names a listed product shows Needs IRB on the result and on the review page, and Approve stays on', async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const project = testInfo.project.name;
  await signInAt(page, '/marketing/create', 'creator');
  await page.getByRole('textbox', { name: /^Brief/ }).fill('A calm clinic waiting room where a nurse welcomes an adult visitor, for a research study post.');
  await page.getByRole('textbox', { name: /^Caption/ }).fill('Ask the study team about Zorvelex and how the research study works.');
  await page.getByRole('button', { name: 'Create draft' }).click();
  await expect(page).toHaveURL(/\/marketing\/create\/[^/]+$/, { timeout: 15_000 });
  const id = new URL(page.url()).pathname.split('/').pop()!;

  await page.getByRole('button', { name: /^Validate version \d+$/ }).click();
  await expect(seen(page, 'Validation finished').first()).toBeAttached({ timeout: 20_000 });

  // The caption tab: the result is still the result, with the notice beside it.
  await card(page, 'Caption').click();
  const notice = page.locator('[data-tour="irb-notice"]');
  await expect(notice.getByText('Needs IRB')).toBeVisible();
  await expect(notice.getByText(FOUND)).toBeVisible();
  await expect(notice.getByText('It does not block approval.', { exact: false })).toBeVisible();
  await expect(page.getByText('Needs IRB', { exact: true }).first()).toBeVisible();
  await settle(page);
  await shoot(page, project, '1-caption-result');
  const audit = await auditLayout(page, testInfo, `needs-irb-result-${project}`);
  expect(audit.issues, 'layout of the result').toEqual([]);

  // The brief names nothing: no notice there.
  await card(page, 'Brief').click();
  await expect(page.locator('[data-tour="irb-notice"]')).toHaveCount(0);

  // An image, checked too, so every check of the version has passed.
  await page.getByRole('link', { name: 'Back to the draft' }).click();
  await page.getByRole('button', { name: 'Generate image' }).click();
  await expect(seen(page, 'Image ready').first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: /^Validate version \d+$/ }).click();
  await expect(seen(page, 'Validation finished').first()).toBeAttached({ timeout: 20_000 });

  // The review page: the notice names the part; the caption row carries the badge; Approve is not held by it.
  await signInAt(page, `/marketing/approvals/post/${id}`, 'reviewer');
  const org = page.locator('li button', { hasText: 'NRC (simulation)' });
  if (await org.count()) await org.click();
  await page.getByRole('combobox', { name: /Channel account/ }).click();
  await page.getByRole('option').first().click();
  const review = page.locator('[data-tour="irb-notice"]');
  await expect(review.getByText(`Caption: ${FOUND}`)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Checks' }).getByText('Needs IRB')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve', exact: true })).not.toHaveAttribute('aria-disabled', 'true');
  await settle(page);
  await shoot(page, project, '2-review-page');
  const reviewAudit = await auditLayout(page, testInfo, `needs-irb-review-${project}`);
  expect(reviewAudit.issues, 'layout of the review page').toEqual([]);

  // Dark mode, on the review page.
  await page.evaluate(() => localStorage.setItem('theme', 'dark'));
  await page.emulateMedia({ colorScheme: 'dark' });
  // A reload signs the simulation user out: sign in again on the same page; the theme stays saved.
  await signInAt(page, `/marketing/approvals/post/${id}`, 'reviewer');
  if (await org.count()) await org.click();
  await page.getByRole('combobox', { name: /Channel account/ }).click();
  await page.getByRole('option').first().click();
  await expect(page.locator('[data-tour="irb-notice"]').getByText('Needs IRB')).toBeVisible();
  await settle(page);
  await shoot(page, project, '3-review-page-dark');
  const dark = await auditLayout(page, testInfo, `needs-irb-review-dark-${project}`);
  expect(dark.issues, 'layout in dark mode').toEqual([]);
});
