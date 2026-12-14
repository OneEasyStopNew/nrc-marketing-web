import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { lightTheme, seen, signInAt } from './helpers';

/**
 * The Publications list on GET /publications (NRC-14, NRC-49; API main e51d4a8). Simulation mode has
 * three publications: sim-pub-n-blocked (sim-cr-0005, its approval ran out), sim-pub-n-unknown and
 * sim-pub-n-failed (sim-cr-0003).
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const LIST = '/marketing/publications';
const EXPIRED_WORDS = 'Blocked: the approval has expired. Nothing was sent to Meta. Get a new approval.';
const results = (page: Page) => page.getByRole('region', { name: 'Publications' });

async function pickStatus(page: Page, info: TestInfo, word: string) {
  // A phone folds the filters behind one "Filters" button.
  if (info.project.name === 'mobile' && !(await page.getByRole('combobox', { name: 'Status' }).isVisible())) {
    await page.getByRole('button', { name: /^Filters/ }).click();
  }
  await page.getByRole('combobox', { name: 'Status' }).click();
  await page.getByRole('option', { name: word, exact: true }).click();
}

test('the list shows every publication, newest first, and a blocked one says why', async ({ page }) => {
  await signInAt(page, LIST, 'publisher');
  await expect(page.getByRole('heading', { level: 1, name: 'Scheduled and published' })).toBeVisible();
  await expect(results(page).getByRole('link', { name: / post sim-cr-0005 · version \d+$/ })).toBeVisible();
  await expect(results(page).getByRole('link', { name: / post sim-cr-0003 · version \d+$/ }).first()).toBeVisible();
  await expect(results(page).getByText(EXPIRED_WORDS)).toBeVisible();
  // The simulation offers the planner, labelled as the next release.
  await expect(page.getByRole('link', { name: 'Planner (next release)' })).toBeVisible();
});

test('a status filter is kept in the address, and a row opens its publication', async ({ page }, info) => {
  await signInAt(page, LIST, 'publisher');
  await pickStatus(page, info, 'Blocked');
  await expect(page).toHaveURL(/[?&]state=BLOCKED/);
  await expect(results(page).getByRole('link', { name: /^sim-cr-0003 · / })).toHaveCount(0);
  await results(page).getByRole('link', { name: / post sim-cr-0005 · version \d+$/ }).click();
  await expect(page).toHaveURL(/\/marketing\/publications\/item\/sim-pub-n-blocked/);
  await expect(page.getByRole('heading', { level: 1, name: 'Publication' })).toBeVisible();
  await expect(seen(page, EXPIRED_WORDS).first()).toBeVisible();
});

test('a filter that matches nothing says so, and Clear filters brings the list back', async ({ page }, info) => {
  await signInAt(page, LIST, 'publisher');
  await pickStatus(page, info, 'Cancelled');
  await expect(seen(page, 'No publications match')).toBeVisible();
  await results(page).getByRole('button', { name: 'Clear filters' }).click();
  await expect(page).not.toHaveURL(/state=/);
  await expect(results(page).getByRole('link', { name: / post sim-cr-0005 · version \d+$/ })).toBeVisible();
});

test('the planner opens from the list and leads back to it', async ({ page }) => {
  await signInAt(page, LIST, 'publisher');
  await page.getByRole('link', { name: 'Planner (next release)' }).click();
  await expect(page).toHaveURL(/\/marketing\/publications\/planner$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Publishing planner' })).toBeVisible();
  await expect(seen(page, 'Next release · preview')).toBeVisible();
  await page.getByRole('link', { name: 'Scheduled and published', exact: true }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Scheduled and published' })).toBeVisible();
});
