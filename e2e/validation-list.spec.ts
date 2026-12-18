import { expect, test, type Page } from '@playwright/test';
import { lightTheme, seen, signInAt } from './helpers';

/**
 * The Validation list in simulation mode: one page of drafts at a time with a
 * search and filters, and one row per post that opens the post's versions
 * under it, without leaving the list. A post is named by its caption, or by
 * its brief while it has no caption. The local dummy data holds many drafts, so a tab
 * fills a whole page.
 * The seeded drafts and runs live in the local src/mocks/data.ts: sim-cr-0004
 * failed (sim-run-0104), sim-cr-0006 was never checked.
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const LIST = '/marketing/validation';
/** sim-cr-0004: its brief promises 'a guaranteed result', and the list names it by its caption. */
const FAILED = 'Placeholder caption 4 (simulation).';
const NEVER_CHECKED = 'Placeholder brief: short.';

const search = (page: Page) => page.getByRole('searchbox', { name: 'Search briefs' });
const tab = (page: Page, name: string) => page.getByRole('tab', { name: new RegExp(`^${name}`) });
/** The rows of the list (the header row names no post). */
const briefs = (page: Page) => page.getByRole('row').filter({ hasText: /Placeholder (brief|caption)/ });
const row = (page: Page, brief: string) => page.getByRole('row').filter({ hasText: brief });
/** The versions of the open post, under its row. */
const versions = (page: Page) => page.locator('[data-tour="version-history"]');
/** The side panel of one version: its check. */
const side = (page: Page) => page.getByRole('dialog', { name: 'Version 1' });
const pager = (page: Page) => page.locator('[data-tour="list-pager"]');

test('the search narrows the open tab and the counts on every tab', async ({ page }) => {
  await signInAt(page, LIST, 'creator');
  // A full first page, and the pager says how many there are in all.
  await expect(briefs(page)).toHaveCount(10);
  await expect(pager(page)).toContainText(/Showing 1–10 of [\d,]+ drafts/);

  await search(page).fill('guaranteed');
  await expect(briefs(page)).toHaveCount(1);
  await expect(briefs(page)).toContainText(FAILED);
  await expect(tab(page, 'Needs attention')).toContainText('1');
  await expect(tab(page, 'Passed')).toContainText('0');
  await expect(tab(page, 'All drafts')).toContainText('1');

  // The search stays when the tab changes: nothing that passed mentions a guarantee.
  await tab(page, 'Passed').click();
  await expect(seen(page, 'No drafts match')).toBeVisible();

  await search(page).fill('');
  await expect(briefs(page)).toHaveCount(10);
});

test('the pages move through the list, and the address keeps the page', async ({ page }, info) => {
  await signInAt(page, LIST, 'creator');
  const first = await briefs(page).first().innerText();
  // A phone shows "Page 1 of N" with back and next instead of page numbers (ListPager).
  await pager(page).getByRole('button', { name: info.project.name === 'mobile' ? 'Go to next page' : 'Go to page 2', exact: true }).click();
  await expect(pager(page)).toContainText(/Showing 11–20 of/);
  await expect(page).toHaveURL(/[?&]page=2/);
  await expect(briefs(page).first()).not.toHaveText(first);
  // A new search starts again at page 1.
  await search(page).fill('placeholder');
  await expect(pager(page)).toContainText(/Showing 1–10 of/);
  await expect(page).not.toHaveURL(/[?&]page=/);
});

test('a filter narrows the list and is kept in the address', async ({ page }, info) => {
  await signInAt(page, LIST, 'creator');
  // A phone folds the filters behind one "Filters" button.
  if (info.project.name === 'mobile') await page.getByRole('button', { name: 'Filters' }).click();
  await page.getByRole('combobox', { name: 'Check result' }).click();
  await page.getByRole('option', { name: 'Failed' }).click();
  await expect(page).toHaveURL(/[?&]check=FAIL/);
  await expect(row(page, FAILED)).toBeVisible();
  for (const r of await briefs(page).all()) await expect(r).toContainText('Failed');
  await page.getByRole('button', { name: 'Clear filters' }).first().click();
  await expect(page).not.toHaveURL(/check=/);
});

test('a failed post opens its versions under its row, with the reason and the way on', async ({ page }) => {
  await signInAt(page, LIST, 'creator');
  await row(page, FAILED).click();

  await expect(versions(page).getByText('Versions of this post')).toBeVisible();
  const v1 = versions(page).getByRole('row').filter({ hasText: 'Version 1' });
  await expect(v1).toContainText('Current');
  await expect(v1).toContainText('Draft created');
  await expect(v1).toContainText('Failed');
  // One line of why under the result, and the review the list already shows.
  await expect(v1).toContainText('Claims a benefit');
  await expect(v1).toContainText('Changes requested');
  // The list is still there: the address did not change.
  await expect(page).toHaveURL(/\/marketing\/validation$/);

  // Read more opens the whole reason under the version, with the rule it broke.
  await v1.getByRole('button', { name: 'Read more' }).click();
  await expect(versions(page).getByText('Brief: rule SIM-FACTS-1')).toBeVisible();
  await expect(page).toHaveURL(/\/marketing\/validation$/);

  // A click on the version opens its check in the side panel, with the ways on at the bottom.
  await v1.getByText('Draft created').click();
  await expect(side(page).getByRole('heading', { name: '1 finding' })).toBeVisible();
  const finding = side(page).getByRole('list', { name: 'Findings' }).getByRole('listitem');
  await expect(finding).toContainText('SIM-FACTS-1 v2');
  await expect(side(page).getByRole('link', { name: 'Edit brief' })).toBeVisible();
  await expect(page).toHaveURL(/\/marketing\/validation$/);
  await side(page).getByRole('link', { name: 'Open full results' }).click();
  await expect(page).toHaveURL(/\/marketing\/validation\/sim-cr-0004\/sim-run-0104$/);
});

test('the side panel of a version leads to the draft for editing, and Escape closes it', async ({ page }) => {
  await signInAt(page, LIST, 'creator');
  await row(page, FAILED).click();
  await versions(page).getByRole('row').filter({ hasText: 'Version 1' }).getByText('Draft created').click();
  await expect(side(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(side(page)).toBeHidden();
  await expect(versions(page)).toBeVisible();
  await versions(page).getByRole('row').filter({ hasText: 'Version 1' }).getByText('Draft created').click();
  await side(page).getByRole('link', { name: 'Edit brief' }).click();
  await expect(page).toHaveURL(/\/marketing\/create\/sim-cr-0004$/);
});

test('a post reads as plain text, not as a link', async ({ page }) => {
  await signInAt(page, LIST, 'creator');
  const name = row(page, FAILED).getByText(FAILED);
  // Nothing in the row is a link: the row itself is what opens the versions.
  await expect(row(page, FAILED).getByRole('link')).toHaveCount(0);
  // The same colour as the page title: the ordinary text colour, not the accent a link uses.
  const colourOf = (el: Element) => getComputedStyle(el).color;
  expect(await name.evaluate(colourOf)).toBe(await page.getByRole('heading', { level: 1 }).evaluate(colourOf));
  // And no underline when the pointer is over it.
  await name.hover();
  expect(await name.evaluate((el) => getComputedStyle(el).textDecorationLine)).toBe('none');
});

test('a click anywhere on the row opens the versions, and a second click closes them', async ({ page }) => {
  await signInAt(page, LIST, 'creator');
  await row(page, FAILED).getByText('Changes requested').click();
  await expect(versions(page)).toHaveCount(1);
  await row(page, FAILED).getByText('Changes requested').first().click();
  await expect(versions(page)).toHaveCount(0);

  await row(page, NEVER_CHECKED).getByText('Not submitted').click();
  await expect(versions(page).getByRole('row').filter({ hasText: 'Version 1' })).toContainText('Not checked');

  // Opening another post closes the one before: only one is open at a time.
  await row(page, FAILED).getByText('Changes requested').click();
  await expect(versions(page)).toHaveCount(1);
  await expect(versions(page).getByRole('row').filter({ hasText: 'Version 1' })).toContainText('Failed');
});

test('the keyboard opens a row: the arrow at its start, then Enter', async ({ page }) => {
  await signInAt(page, LIST, 'creator');
  await row(page, FAILED).getByRole('button').first().focus();
  await page.keyboard.press('Enter');
  await expect(versions(page).getByText('Versions of this post')).toBeVisible();
});

test('opening the versions keeps the list as it was', async ({ page }) => {
  await signInAt(page, LIST, 'creator');
  await search(page).fill('placeholder');
  await row(page, FAILED).click();
  await expect(versions(page)).toBeVisible();
  await expect(search(page)).toHaveValue('placeholder');
  await expect(pager(page)).toContainText(/Showing 1–10 of/);
});

test('a post that was never checked says so and starts its first check from the side panel', async ({ page }) => {
  await signInAt(page, LIST, 'creator');
  await row(page, NEVER_CHECKED).click();
  const v1 = versions(page).getByRole('row').filter({ hasText: 'Version 1' });
  await expect(v1).toContainText('Not checked');
  await expect(v1).toContainText('Not sent');
  // Its side panel has no results to open, and starts the first check.
  await v1.getByText('Draft created').click();
  await expect(side(page).getByRole('link', { name: 'Open full results' })).toHaveCount(0);
  await side(page).getByRole('button', { name: 'Check now' }).click();
  await expect(page).toHaveURL(/\/marketing\/validation\/sim-cr-0006\/sim-run-/);
});

test('someone who may read drafts but not validate reads the versions too', async ({ page }) => {
  // The publisher holds creative:read without validation:run.
  await signInAt(page, LIST, 'publisher');
  await tab(page, 'All drafts').click();
  await row(page, FAILED).click();
  const v1 = versions(page).getByRole('row').filter({ hasText: 'Version 1' });
  await expect(v1).toContainText('Failed');
  await v1.getByText('Draft created').click();
  await expect(side(page).getByRole('heading', { name: '1 finding' })).toBeVisible();
  await expect(side(page).getByRole('button', { name: /^Check/ })).toHaveCount(0);
});
