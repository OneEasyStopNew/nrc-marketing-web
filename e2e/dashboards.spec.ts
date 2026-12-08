import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { lightTheme, openNav, seen, signInAt } from './helpers';

/**
 * Dashboards (NRC-46) in simulation against the analytics API (NRC-45): /analytics/generation,
 * /validation and /social. A figure the API cannot give shows its reason, never zero; every
 * chart has a table; network figures are never added up across networks.
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

// The tile around a label: the nearest part that also holds the figure (a label with an info icon sits in its own row).
const stat = (page: Page, label: string) => page.getByText(label, { exact: true }).locator('xpath=ancestor::*[.//h2 or .//h3][1]');
/** Moves inside the app without a reload (sign-in drops the query string, and a reload signs the fixture user out). */
async function goTo(page: Page, path: string) {
  await page.evaluate((p) => { window.history.pushState({}, '', p); window.dispatchEvent(new PopStateEvent('popstate')); }, path);
}
// The dummy usage attempts are dated November 2026.
const NOVEMBER_ON = '/marketing/insights?from=2026-11-01&to=2026-12-31';

test('an administrator sees image jobs, their outcomes and the provider spend split from estimates', async ({ page }) => {
  await signInAt(page, '/marketing/insights', 'admin');
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboards' })).toBeVisible();
  await goTo(page, NOVEMBER_ON);
  await expect(seen(page, /^Image jobs: read /)).toBeVisible();
  await expect(stat(page, 'Outcome unknown')).toContainText('1');
  await expect(stat(page, 'Success rate')).toContainText('%');
  await expect(stat(page, 'Cost stated by the provider')).toContainText('$');
  await expect(stat(page, 'Estimated, cost not stated')).toContainText('An estimate, kept apart from stated cost');
  await expect(page.getByRole('progressbar', { name: /^sim-image-fast: / })).toBeVisible();
});

test('a publisher, who may not see spend, is told why instead of a zero', async ({ page }) => {
  await signInAt(page, '/marketing/insights', 'publisher');
  await expect(seen(page, 'Provider spend: not available', { exact: true })).toBeVisible();
  await expect(seen(page, 'Your role cannot see provider spend.')).toBeVisible();
  await expect(stat(page, 'Cost stated by the provider')).toHaveCount(0);
});

test('validation shows results by text, says image checks are not counted yet, and has a table version', async ({ page }) => {
  await signInAt(page, '/marketing/insights', 'admin');
  await page.getByRole('tab', { name: 'Validation' }).click();
  await expect(page.getByRole('progressbar', { name: /^Brief: / })).toBeVisible();
  await expect(seen(page, 'Image checks: not available', { exact: true })).toBeVisible();
  await page.getByRole('radiogroup', { name: 'Show Results by text as' }).getByRole('radio', { name: 'Table' }).click();
  await expect(page.getByRole('table').first()).toContainText('Brief');
});

test('social posts say what each network will report, and the figures download', async ({ page }) => {
  await signInAt(page, '/marketing/insights', 'admin');
  await page.getByRole('tab', { name: 'Social posts' }).click();
  await expect(seen(page, 'Engagement: not available', { exact: true })).toBeVisible();
  await expect(seen(page, 'Publications: not available', { exact: true })).toBeVisible();
  const facebook = page.getByLabel('Facebook', { exact: true });
  await expect(facebook).toContainText('Not collected yet (NRC-14)');
  await expect(facebook).toContainText('Not offered');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download CSV' }).click();
  const csv = await readFile(await (await download).path(), 'utf8');
  expect(csv).toContain('"Network","Figure","From the network","Note"');
  expect(csv).toMatch(/"Dates: \d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2} \(/);
});

test('a creator, who has no analytics:read, gets no Dashboards link', async ({ page }) => {
  await signInAt(page, '/marketing', 'creator');
  await expect((await openNav(page)).getByRole('link', { name: 'Dashboards' })).toHaveCount(0);
});
