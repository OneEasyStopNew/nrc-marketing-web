import { expect, test, type Page } from '@playwright/test';
import { lightTheme, seen, signInAt } from './helpers';

/**
 * The Validation list in simulation mode: one page of drafts at a time with a
 * search and filters, and a side panel that shows a draft's latest check
 * without leaving the list. The local dummy data holds many drafts, so a tab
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
const FAILED = 'Placeholder brief: a guaranteed result for everyone who joins.';
const NEVER_CHECKED = 'Placeholder brief: short.';

const search = (page: Page) => page.getByRole('searchbox', { name: 'Search briefs' });
const tab = (page: Page, name: string) => page.getByRole('tab', { name: new RegExp(`^${name}`) });
/** The rows of the list (the header row has no brief). */
const briefs = (page: Page) => page.getByRole('row').filter({ hasText: /Placeholder brief/ });
const row = (page: Page, brief: string) => page.getByRole('row').filter({ hasText: brief });
const panel = (page: Page) => page.getByRole('dialog', { name: 'Compliance check' });
const pager = (page: Page) => page.locator('[data-tour="list-pager"]');

test('the search narrows the open tab and the counts on every tab', async ({ page }) => {
  await signInAt(page, LIST, 'creator');
  // A full first page, and the pager says how many there are in all.
  await expect(briefs(page)).toHaveCount(20);
  await expect(pager(page)).toContainText(/Showing 1–20 of [\d,]+ drafts/);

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
  await expect(briefs(page)).toHaveCount(20);
});

test('the pages move through the list, and the address keeps the page', async ({ page }, info) => {
  await signInAt(page, LIST, 'creator');
  const first = await briefs(page).first().innerText();
  // A phone shows "Page 1 of N" with back and next instead of page numbers (ListPager).
  await pager(page).getByRole('button', { name: info.project.name === 'mobile' ? 'Go to next page' : /page 2/i }).click();
  await expect(pager(page)).toContainText(/Showing 21–40 of/);
  await expect(page).toHaveURL(/[?&]page=2/);
  await expect(briefs(page).first()).not.toHaveText(first);
  // A new search starts again at page 1.
  await search(page).fill('placeholder');
  await expect(pager(page)).toContainText(/Showing 1–20 of/);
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

test('a failed draft opens its check in a side panel, with the finding and the way on', async ({ page }) => {
  await signInAt(page, LIST, 'creator');
  await row(page, FAILED).click();

  await expect(panel(page)).toBeVisible();
  await expect(panel(page).getByRole('heading', { name: FAILED })).toBeVisible();
  await expect(panel(page).getByText('Fix the findings below, then validate again.')).toBeVisible();
  await expect(panel(page).getByRole('heading', { name: '1 finding' })).toBeVisible();
  const finding = panel(page).getByRole('list', { name: 'Findings' }).getByRole('listitem');
  await expect(finding).toContainText('SIM-FACTS-1 v2');
  await expect(finding).toContainText('Claims a benefit the approved study facts do not state');
  await expect(panel(page).getByRole('list', { name: 'Checks by area' }).getByRole('listitem').filter({ hasText: 'Study facts' })).toContainText('Failed');
  await expect(panel(page).getByText('Changes requested')).toBeVisible();
  // The list is still there behind the panel: the address did not change.
  expect(new URL(page.url()).pathname).toBe(LIST);

  await panel(page).getByRole('link', { name: 'Open full results' }).click();
  await expect(page).toHaveURL(/\/marketing\/validation\/sim-cr-0004\/sim-run-0104$/);
  await expect(page.getByRole('heading', { name: 'Validation results' })).toBeVisible();
});

test('a brief reads as plain text, not as a link', async ({ page }) => {
  await signInAt(page, LIST, 'creator');
  const brief = row(page, FAILED).getByText(FAILED);
  // Nothing in the row is a link or a button: the row itself is what opens the panel.
  await expect(row(page, FAILED).getByRole('link')).toHaveCount(0);
  await expect(row(page, FAILED).getByRole('button')).toHaveCount(0);
  // The same colour as the page title: the ordinary text colour, not the accent a link uses.
  const colourOf = (el: Element) => getComputedStyle(el).color;
  expect(await brief.evaluate(colourOf)).toBe(await page.getByRole('heading', { level: 1 }).evaluate(colourOf));
  // And no underline when the pointer is over it.
  await brief.hover();
  expect(await brief.evaluate((el) => getComputedStyle(el).textDecorationLine)).toBe('none');
});

test('a click anywhere on the row opens the panel, not only on the brief', async ({ page }) => {
  await signInAt(page, LIST, 'creator');
  await row(page, FAILED).getByText('Changes requested').click();
  await expect(panel(page).getByRole('heading', { name: FAILED })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();

  await row(page, NEVER_CHECKED).getByText(/days ago/).last().click();
  await expect(panel(page).getByRole('heading', { name: NEVER_CHECKED })).toBeVisible();
});

test('the keyboard opens a row: Tab to it, then Enter', async ({ page }) => {
  await signInAt(page, LIST, 'creator');
  await row(page, FAILED).focus();
  await expect(row(page, FAILED)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(panel(page).getByRole('heading', { name: FAILED })).toBeVisible();
});

test('the panel leads to the draft for editing', async ({ page }) => {
  await signInAt(page, LIST, 'creator');
  await row(page, FAILED).click();
  await panel(page).getByRole('link', { name: 'Edit brief' }).click();
  await expect(page).toHaveURL(/\/marketing\/create\/sim-cr-0004$/);
});

test('closing the panel returns to the list as it was', async ({ page }) => {
  await signInAt(page, LIST, 'creator');
  await search(page).fill('placeholder');
  await row(page, FAILED).click();
  await expect(panel(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await expect(search(page)).toHaveValue('placeholder');
  await expect(row(page, FAILED)).toBeVisible();
  await expect(pager(page)).toContainText(/Showing 1–20 of/);
});

test('a draft that was never checked says so and starts its first check from the panel', async ({ page }) => {
  await signInAt(page, LIST, 'creator');
  await row(page, NEVER_CHECKED).click();

  await expect(panel(page).getByText('Not checked yet')).toBeVisible();
  await expect(panel(page).getByRole('link', { name: 'Open full results' })).toHaveCount(0);
  await panel(page).getByRole('button', { name: 'Check now' }).click();
  await expect(page).toHaveURL(/\/marketing\/validation\/sim-cr-0006\/sim-run-/);
});

test('someone who may read drafts but not validate reads the check and cannot start one', async ({ page }) => {
  // The publisher holds creative:read without validation:run.
  await signInAt(page, LIST, 'publisher');
  await tab(page, 'All drafts').click();
  await row(page, FAILED).click();
  await expect(panel(page).getByRole('heading', { name: '1 finding' })).toBeVisible();
  await expect(panel(page).getByRole('button', { name: /^Check/ })).toHaveCount(0);
});
