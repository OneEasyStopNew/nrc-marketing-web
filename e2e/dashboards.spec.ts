import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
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

/** An Astryx dropdown: open it, then pick the option. */
async function choose(page: Page, within: Page | Locator, name: string, option: string) {
  await within.getByRole('combobox', { name }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
  // On a phone the options sit in a sheet that closes with an animation; typing before it is gone is lost.
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

// Dinesh's API PR #101 sample week (1 to 7 Dec 2026): three confirmed posts, two on Facebook, one on Instagram.
const SAMPLE_WEEK = '/marketing/insights?view=social&from=2026-12-01&to=2026-12-07';

test('social posts show approvals, publications and Meta engagement per network, day and post (API #101)', async ({ page }) => {
  await signInAt(page, '/marketing/insights', 'admin');
  await goTo(page, SAMPLE_WEEK);
  await expect(stat(page, 'Approved')).toContainText('4');
  await expect(stat(page, 'Published')).toContainText('Facebook 2, Instagram 1');
  await expect(seen(page, 'Engagement: not available', { exact: true })).toHaveCount(0);

  // Per network: reach is never added up, and a figure no post reported is named, not shown as 0.
  const facebook = page.getByLabel('Facebook engagement', { exact: true });
  await expect(facebook).toContainText('2,800');
  await expect(facebook).toContainText('Not added up');
  await expect(facebook).toContainText('No post reported: Impressions, Saves, Watch time.');

  await choose(page, page, 'Figure by publish day', 'Reactions');
  await expect(page.getByRole('progressbar', { name: /^2026-12-03 · Facebook: / })).toBeVisible();

  // Per post: a missing figure says why.
  const posts = page.locator('[data-tour="dashboard-posts"]');
  await expect(posts).toContainText('Synthetic Clinic IG');
  await expect(posts).toContainText('The network has not reported it yet');
  await expect(posts).toContainText('Showing 1–3 of 3 posts');
  await choose(page, posts, 'Network', 'Instagram');
  await expect(posts).toContainText('Showing 1–1 of 1 posts');
  await posts.getByRole('searchbox', { name: 'Search posts' }).fill('no such account');
  await expect(posts).toContainText('No post matches.');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download CSV' }).click();
  const csv = await readFile(await (await download).path(), 'utf8');
  expect(csv).toContain('"Network","Figure","From the network","Note"');
  expect(csv).toContain('"Published at","Network","Account","Publication","Figure","Unit","Value","Why not available","Read at"');
  expect(csv).toContain('"saves","count","","DATA_DELAYED"');
  expect(csv).toMatch(/"Dates: 2026-12-01 to 2026-12-07 \(/);
});

test('social posts on dates without a published post say so, and still list what each network reports', async ({ page }) => {
  await signInAt(page, '/marketing/insights', 'admin');
  await goTo(page, '/marketing/insights?view=social&from=2026-11-01&to=2026-11-30');
  await expect(seen(page, 'No confirmed post was published in these dates.')).toBeVisible();
  await expect(page.getByLabel('Facebook', { exact: true })).toContainText('Collecting');
});

test('a creator, who has no analytics:read, gets no Dashboards link', async ({ page }) => {
  await signInAt(page, '/marketing', 'creator');
  await expect((await openNav(page)).getByRole('link', { name: 'Dashboards' })).toHaveCount(0);
});
