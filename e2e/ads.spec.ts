import { expect, test, type Page } from '@playwright/test';
import { auditLayout, lightTheme, seen, settle, signInAgain, signInAt } from './helpers';

/**
 * Meta ads (NRC-55), in simulation. The ad account of a social set runs on API PR #55's contract
 * (api/adAccounts.ts); the campaigns on the proposed contract (api/ads.ts). A post runs as an ad
 * only after the rules pass; the campaign starts paused; the person who asked for a change can
 * never approve it; the emergency stop pauses everything at once.
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const shoot = (page: Page, name: string) => page.screenshot({ path: `e2e-results/ads/${name}.png`, fullPage: true });

test('the ads page shows the ad account, the next-release label and a paged campaign list', async ({ page }, testInfo) => {
  await signInAt(page, '/marketing/ads', 'admin');
  await expect(page.getByRole('heading', { level: 1, name: 'Ads' })).toBeVisible();
  await expect(seen(page, /No ad account is connected to NRC US \(simulation\)/)).toBeVisible();
  await expect(seen(page, 'Next release · preview')).toBeVisible();
  await expect(seen(page, /Showing 1–20 of 64 campaigns/)).toBeVisible();
  await settle(page);
  await shoot(page, '1-ads-list');
  for (const width of [1440, 1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const audit = await auditLayout(page, testInfo, `ads-list-${width}`);
    expect(audit.issues, `layout at ${width}`).toEqual([]);
  }
});

test('an administrator connects the ad account: Meta login, pick one, then the health check', async ({ page }, testInfo) => {
  await signInAt(page, '/marketing/ads', 'admin');
  const card = page.getByLabel('Ad account', { exact: true });
  await card.getByRole('button', { name: 'Connect ad account' }).click();
  await signInAgain(page, 'admin');

  // Back from Meta on the page of the social set it was started for, with the address cleaned.
  const dialog = page.getByRole('dialog', { name: 'Choose the ad account' });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/marketing\/ads\/sets\/sim-set-us$/);
  await expect(dialog.getByRole('radio', { name: 'NRC ad account (simulation)' })).toBeChecked();
  await settle(page);
  await shoot(page, '0-choose-ad-account');
  await dialog.getByRole('button', { name: 'Connect this ad account' }).click();
  await expect(dialog).toHaveCount(0);

  await expect(card.getByText('Test only', { exact: true })).toBeVisible();
  await expect(card.getByText('NRC ad account (simulation)', { exact: true })).toBeVisible();
  await expect(card.getByText(/development mode \(simulation\)/)).toBeVisible();
  await card.getByRole('button', { name: 'Check now' }).click();
  await expect(seen(page, 'Meta rejected 1 ad recently')).toBeVisible();
  await expect(seen(page, 'Sim ad: placeholder caption')).toBeVisible();
  await settle(page);
  await shoot(page, '0-ad-account-connected');
  for (const width of [1440, 1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const audit = await auditLayout(page, testInfo, `ads-ad-account-${width}`);
    expect(audit.issues, `layout at ${width}`).toEqual([]);
  }

  // Disconnect asks first and keeps the record as Disconnected.
  await card.getByRole('button', { name: 'Disconnect' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Disconnect' }).click();
  await expect(card.getByText(/Disconnected in Marketing\. Connect an ad account again/)).toBeVisible();
  await expect(card.getByRole('button', { name: 'Connect ad account' })).toBeVisible();
});

test('a failed ads login says what happened and what to do', async ({ page }) => {
  await signInAt(page, '/marketing/ads/sets/sim-set-us?meta_connection=sim-ads-connection-failed&meta_connect=failed', 'admin');
  await expect(seen(page, /Meta found no ad account for that login/)).toBeVisible();
  await expect(page).toHaveURL(/\/marketing\/ads\/sets\/sim-set-us$/);
});

test('a publisher sees the ads page without the ad account controls', async ({ page }) => {
  await signInAt(page, '/marketing/ads', 'publisher');
  await expect(seen(page, /An administrator connects NRC's Meta ad account here/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Connect ad account' })).toHaveCount(0);
});

test('the needs-approval tab lists only campaigns waiting for a second person', async ({ page }) => {
  await signInAt(page, '/marketing/ads', 'admin');
  await page.getByRole('tab', { name: /Needs approval/ }).click();
  await expect(page).toHaveURL(/view=NEEDS_APPROVAL/);
  await expect(seen(page, /Waiting for approval:/).first()).toBeVisible();
});

test('a post that breaks a rule is blocked with evidence, and nothing is created', async ({ page }) => {
  await signInAt(page, '/marketing/ads/new', 'admin');
  await page.getByRole('row', { name: /Get paid \$500/ }).getByRole('button', { name: 'Choose' }).click();
  await page.getByRole('textbox', { name: /Budget a day/ }).fill('20');
  await page.getByRole('button', { name: 'Check rules' }).click();
  await expect(seen(page, 'No emphasis on payment', { exact: false })).toBeVisible();
  await expect(seen(page, /Evidence: “Get paid”/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create paused campaign' })).toBeDisabled();
  await settle(page);
  await shoot(page, '2-run-as-ad-blocked');
});

test('a good post creates a paused campaign that its creator cannot approve', async ({ page }) => {
  await signInAt(page, '/marketing/ads/new', 'admin');
  await page.getByRole('row', { name: /Approved caption placeholder, study A/ }).getByRole('button', { name: 'Choose' }).click();
  await page.getByRole('textbox', { name: /Budget a day/ }).fill('25');
  await page.getByRole('button', { name: 'Check rules' }).click();
  await expect(seen(page, 'The ad passes every rule')).toBeVisible();
  await settle(page);
  await shoot(page, '3-run-as-ad-passed');
  await page.getByRole('button', { name: 'Create paused campaign' }).click();
  await expect(page).toHaveURL(/\/marketing\/ads\/campaigns\/sim-camp-/);
  await expect(seen(page, 'Paused, waiting for activation').first()).toBeVisible();
  await expect(seen(page, /You asked for this change, so another person/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0);
  await settle(page);
  await shoot(page, '4-campaign-waiting');
});

test('another person approves an activation, and the emergency stop pauses everything', async ({ page }) => {
  // sim-camp-004 was asked for by Sim Publisher, so the administrator may approve it.
  await signInAt(page, '/marketing/ads/campaigns/sim-camp-004', 'admin');
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(seen(page, 'Running').first()).toBeVisible();
  await settle(page);
  await shoot(page, '5-campaign-running');

  await page.getByRole('link', { name: 'Ads' }).first().click();
  await page.getByRole('button', { name: 'Emergency stop' }).click();
  await page.getByRole('textbox', { name: /Reason/ }).fill('Simulation test of the stop');
  await page.getByRole('button', { name: 'Stop every ad' }).click();
  await expect(seen(page, 'Emergency stop is on. No ad can run.')).toBeVisible();
  await page.getByRole('tab', { name: /^Running/ }).click();
  await expect(seen(page, 'No campaigns')).toBeVisible();
  await settle(page);
  await shoot(page, '6-emergency-stop');
});

test('"Run as ad" on a published Facebook post opens the form with that post chosen', async ({ page }) => {
  await signInAt(page, '/marketing/publications/planner', 'admin');
  await page.getByRole('tab', { name: /^History/ }).click();
  // History holds many posts; search for this one.
  await page.getByRole('searchbox', { name: 'Search posts' }).fill('sim-cr-0001');
  await page.getByRole('button', { name: 'sim-cr-0001 · version 2' }).first().click();
  await page.getByRole('link', { name: 'Run as ad' }).click();
  await expect(page).toHaveURL(/\/marketing\/ads\/new\?post=sim-pub-0003/);
  await expect(seen(page, '2. Audience, budget and dates')).toBeVisible();
  await expect(seen(page, 'Placeholder caption, earlier version (simulation).').first()).toBeVisible();
  await settle(page);
  await shoot(page, '7-run-as-ad-from-publication');
  // Back to the list of posts, and the address forgets the linked post.
  await page.getByRole('button', { name: 'Choose another post' }).click();
  await expect(seen(page, '1. Choose the post')).toBeVisible();
  await expect(page).not.toHaveURL(/post=/);
});

test('a linked post that may not run as an ad says so and offers the list', async ({ page }) => {
  // sim-pub-0004 went out on Facebook but is not in the ads list of approved posts (a partly failed post).
  // Tokens live in memory, so the page is reached through the app, not page.goto().
  await signInAt(page, '/marketing/publications/planner', 'admin');
  await page.getByRole('tab', { name: /^Needs attention/ }).click();
  await page.getByRole('button', { name: 'sim-cr-0001 · version 2' }).first().click();
  await page.getByRole('link', { name: 'Run as ad' }).click();
  await expect(page).toHaveURL(/post=sim-pub-0004/);
  await expect(seen(page, 'This post cannot run as an ad')).toBeVisible();
  await expect(seen(page, '1. Choose the post')).toBeVisible();
});
