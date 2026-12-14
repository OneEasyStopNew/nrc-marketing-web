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

/** Moves inside the app without a reload (sign-in drops the query string, and a reload signs the fixture user out). */
async function goTo(page: Page, path: string) {
  await page.evaluate((p) => { window.history.pushState({}, '', p); window.dispatchEvent(new PopStateEvent('popstate')); }, path);
}
// The dummy usage attempts are dated November 2026.
const NOVEMBER_ON = '/marketing/insights?from=2026-11-01&to=2026-12-31';

test('an administrator sees image jobs, their outcomes and the provider spend split from estimates', async ({ page }) => {
  await signInAt(page, '/marketing/insights', 'admin');
  await expect(page.getByRole('heading', { level: 1, name: 'Analytics' })).toBeVisible();
  await goTo(page, NOVEMBER_ON);
  // One line says how current the figures are; the detail per source is behind its (i).
  await expect(seen(page, /^Updated /)).toBeVisible();
  const main = page.getByRole('main');
  await expect(main).toContainText('1 outcome unknown');
  await expect(main).toContainText('5 made, 1 failed');
  await expect(seen(page, 'Cost from the provider', { exact: true }).first()).toBeVisible();
  await expect(seen(page, 'Estimated cost', { exact: true }).first()).toBeVisible();
  await expect(page.getByLabel('Jobs by model', { exact: true }).first()).toContainText('sim-image-fast');
});

test('a publisher, who may not see spend, is told why instead of a zero', async ({ page }) => {
  await signInAt(page, '/marketing/insights', 'publisher');
  await expect(page.getByLabel('Not available yet', { exact: true }).first()).toContainText('Your role cannot see provider spend.');
});

test('compliance checks show results by text and say image checks are not counted yet', async ({ page }) => {
  await signInAt(page, '/marketing/insights', 'admin');
  await page.getByRole('tab', { name: 'Compliance checks' }).click();
  await expect(seen(page, 'Results by text', { exact: true })).toBeVisible();
  await expect(seen(page, 'Brief', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Not available yet', { exact: true }).first()).toContainText('Image checks are not stored as validation runs yet.');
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
  await expect(page.getByRole('main')).toContainText('3 posts · 3 still current');
  await expect(page.getByLabel('Published by network', { exact: true }).first()).toContainText('Instagram');
  await expect(seen(page, 'Engagement: not available', { exact: true })).toHaveCount(0);

  // Per network: reach is never added up, and a figure no post reported is named, not shown as 0.
  const facebook = page.getByLabel('Facebook engagement', { exact: true });
  await expect(facebook).toContainText('2,800');
  await expect(facebook).toContainText('Not added up');
  await expect(facebook).toContainText('No post reported: Impressions, Saves, Watch time.');

  await choose(page, page, 'Figure', 'Reactions');
  await expect(seen(page, 'Reactions by publish day', { exact: true })).toBeVisible();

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
  await expect(page.getByLabel('What each network reports', { exact: true }).first()).toContainText('Facebook');
});

test('a creator, who has no analytics:read, gets no Analytics group', async ({ page }) => {
  await signInAt(page, '/marketing', 'creator');
  await expect((await openNav(page)).getByRole('button', { name: 'Analytics', exact: true })).toHaveCount(0);
});
