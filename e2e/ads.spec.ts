import { expect, test, type Page } from '@playwright/test';
import { auditLayout, closeNotes, lightTheme, seen, settle, signInAgain, signInAt } from './helpers';

/**
 * Meta ads (NRC-51/52/54), in simulation, on the API contract (api/adAccounts.ts, api/adRuns.ts).
 * A published Facebook post runs as an ad; the run is created paused; a second person activates it,
 * never its creator; the emergency stop pauses everything and lifting it restarts nothing.
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const shoot = (page: Page, name: string) => page.screenshot({ path: `e2e-results/ads/${name}.png`, fullPage: true });

/** A short toast shows its whole message; a long one has Read more (14 Dec 2026). Opens it when there is one. */
async function readMore(page: Page) {
  const more = page.getByRole('button', { name: 'Read more' });
  if (await more.count()) await more.first().click();
}

test('the ads page shows the ad account, the emergency stop and a paged list of ad runs', async ({ page }, testInfo) => {
  // The set list is sorted by name (as the API does), so open the US set by its address.
  await signInAt(page, '/marketing/ads/sets/sim-set-us', 'admin');
  // The ad account is setup: its own page under Settings, apart from the daily ad runs.
  await expect(page.getByRole('heading', { level: 1, name: 'Ad accounts' })).toBeVisible();
  await expect(seen(page, /No ad account is connected to NRC US \(simulation\)/)).toBeVisible();
  await visit(page, '/marketing/ads');
  await expect(page.getByRole('heading', { level: 1, name: 'Ads' })).toBeVisible();
  await expect(seen(page, 'Ads simulator')).toBeVisible();
  await expect(seen(page, 'Showing 1–10 ad runs · page 1')).toBeVisible();
  await settle(page);
  await shoot(page, '1-ads-list');
  for (const width of [1440, 1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const audit = await auditLayout(page, testInfo, `ads-list-${width}`);
    expect(audit.issues, `layout at ${width}`).toEqual([]);
  }
});

test('an administrator connects the ad account: Meta login, pick one, then the health check', async ({ page }, testInfo) => {
  await signInAt(page, '/marketing/ads/sets/sim-set-us', 'admin');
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
  await signInAt(page, '/marketing/ads/accounts', 'publisher');
  await expect(seen(page, /An administrator connects NRC's Meta ad account here/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Connect ad account' })).toHaveCount(0);
});

/** Picks a status in the ad runs list. A phone folds the filters behind one "Filters" button. */
async function filterStatus(page: Page, phone: boolean, status: string) {
  if (phone) await page.getByLabel('Ad runs', { exact: true }).getByRole('button', { name: 'Filters' }).click();
  await page.getByRole('combobox', { name: 'Status' }).click();
  await page.getByRole('option', { name: status }).click();
  if (phone) await page.keyboard.press('Escape');
}

test('the status filter keeps to paused runs and is kept in the address', async ({ page }, info) => {
  await signInAt(page, '/marketing/ads', 'admin');
  const list = page.getByLabel('Ad runs', { exact: true });
  await filterStatus(page, info.project.name === 'mobile', 'Paused');
  await expect(page).toHaveURL(/state=PAUSED/);
  await expect(list.getByRole('cell', { name: /^Paused, waiting for activation/ }).first()).toBeVisible();
  await expect(list.getByRole('cell', { name: /^Running/ })).toHaveCount(0);
});

test('a published Facebook post becomes a paused ad that its creator cannot activate', async ({ page }, testInfo) => {
  await signInAt(page, '/marketing/ads/new', 'admin');
  await expect(seen(page, '1. Choose the post')).toBeVisible();
  await page.getByRole('row').filter({ hasText: 'Can run as an ad' }).first().getByRole('button', { name: 'Choose' }).click();
  await page.getByRole('textbox', { name: /Study site/ }).fill('sim-doral');
  await page.getByRole('textbox', { name: /Budget a day/ }).fill('25');
  await settle(page);
  await shoot(page, '2-run-as-ad-form');
  for (const width of [1440, 1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const audit = await auditLayout(page, testInfo, `ads-new-${width}`);
    expect(audit.issues, `layout at ${width}`).toEqual([]);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: 'Create paused ad' }).click();
  await expect(page).toHaveURL(/\/marketing\/ads\/runs\/sim-adrun-/);
  await expect(seen(page, 'Paused, waiting for activation').first()).toBeVisible();
  // A toast at the bottom-right (in the page on a phone): the rest is behind Read more.
  await expect(seen(page, 'Waiting for a second person')).toBeVisible();
  await readMore(page);
  await expect(seen(page, /You created this ad, so someone else with approval rights activates it/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Activate' })).toHaveCount(0);
  await settle(page);
  await shoot(page, '3-ad-run-waiting');
  for (const width of [1440, 1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const audit = await auditLayout(page, testInfo, `ads-run-${width}`);
    expect(audit.issues, `layout at ${width}`).toEqual([]);
  }
});

test('a second person activates a paused ad', async ({ page }) => {
  // sim-adrun-0008 was created by Sim Publisher and never ran, so the administrator may activate it.
  await signInAt(page, '/marketing/ads/runs/sim-adrun-0008', 'admin');
  await expect(seen(page, 'Paused, waiting for activation').first()).toBeVisible();
  await page.getByRole('button', { name: 'Activate' }).click();
  await expect(seen(page, 'Running').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Activate' })).toHaveCount(0);
  await settle(page);
  await shoot(page, '4-ad-run-running');
});

test('the emergency stop pauses every ad, and lifting it restarts nothing', async ({ page }, info) => {
  await signInAt(page, '/marketing/ads', 'admin');
  await page.getByRole('button', { name: 'Emergency stop' }).click();
  await page.getByRole('textbox', { name: /Reason/ }).fill('Simulation test of the stop');
  await page.getByRole('button', { name: 'Stop every ad' }).click();
  await expect(seen(page, 'The emergency stop is on. No ad can be activated or resumed.')).toBeVisible();
  const list = page.getByLabel('Ad runs', { exact: true });
  await filterStatus(page, info.project.name === 'mobile', 'Running');
  await expect(list.getByText('No ad runs', { exact: false }).first()).toBeVisible();
  await settle(page);
  await shoot(page, '5-emergency-stop');
  await page.getByRole('button', { name: 'Lift the stop' }).click();
  await expect(seen(page, 'The emergency stop is on. No ad can be activated or resumed.')).toHaveCount(0);
  await expect(list.getByText('No ad runs', { exact: false }).first()).toBeVisible();
});

/** Goes to an address inside the running app without reloading it: sign-in keeps no query string. */
async function visit(page: Page, url: string) {
  await page.evaluate((u) => { window.history.pushState({}, '', u); window.dispatchEvent(new PopStateEvent('popstate')); }, url);
  await settle(page);
}

test('"Run as ad" on a published Facebook post opens the form with that post chosen', async ({ page }) => {
  await signInAt(page, '/marketing/publications/item/sim-pub-n-live', 'admin');
  await closeNotes(page);
  await page.getByRole('link', { name: 'Run as ad' }).click();
  await expect(page).toHaveURL(/\/marketing\/ads\/new\?post=sim-pub-n-live/);
  await expect(seen(page, '2. Audience, budget and dates')).toBeVisible();
  await page.getByRole('button', { name: 'Choose another post' }).click();
  await expect(seen(page, '1. Choose the post')).toBeVisible();
  await expect(page).not.toHaveURL(/post=/);
});

test('a linked post that may not run as an ad says so and offers the list', async ({ page }) => {
  await signInAt(page, '/marketing/ads', 'admin');
  await visit(page, '/marketing/ads/new?post=sim-pub-n-failed');
  await expect(seen(page, 'This post cannot run as an ad')).toBeVisible();
  await page.getByRole('button', { name: 'Choose another post' }).click();
  await expect(seen(page, '1. Choose the post')).toBeVisible();
});

// NRC-55: Meta did not confirm a pause (Dinesh's fix/NRC-52-unconfirmed-compensating-pause). The run
// says the pause is requested and may still spend, and offers Pause again; pausing settles it.
test('an unconfirmed pause says the ad may still spend, and Pause again settles it', async ({ page }) => {
  await signInAt(page, '/marketing/ads/runs/sim-adrun-0007', 'admin');
  await expect(page.getByText('Pause requested', { exact: true }).first()).toBeVisible();
  await expect(seen(page, 'Pause requested, may still be spending until Meta confirms')).toBeVisible();
  // A toast at the bottom-right (in the page on a phone): the rest is behind Read more.
  await readMore(page);
  await expect(seen(page, /NRC keeps sending the pause until Meta confirms it/)).toBeVisible();
  // One box, not two: the unconfirmed pause already says the page updates by itself.
  await expect(page.getByText('A change is being sent to Meta')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Check with Meta' })).toBeVisible();

  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(seen(page, 'Ad paused')).toBeVisible();
  await expect(seen(page, 'Pause requested, may still be spending until Meta confirms')).toHaveCount(0);
  await expect(page.getByText('Pause requested', { exact: true })).toHaveCount(0);
});

test('the ad account card warns about Meta payments and links to Meta billing (API PR 84)', async ({ page }, testInfo) => {
  await signInAt(page, '/marketing/ads/sets/sim-set-us?simtools=1', 'admin');
  const card = page.getByLabel('Ad account', { exact: true });
  await card.getByRole('button', { name: 'Connect ad account' }).click();
  await signInAgain(page, 'admin');
  const dialog = page.getByRole('dialog', { name: 'Choose the ad account' });
  await dialog.getByRole('button', { name: 'Connect this ad account' }).click();
  await expect(dialog).toHaveCount(0);

  await card.getByRole('button', { name: 'Make Meta report a failed payment' }).click();
  await expect(seen(page, 'Meta could not take the payment', { exact: true })).toBeVisible();
  const billing = page.getByRole('link', { name: 'Open Meta billing' }).first();
  await expect(billing).toHaveAttribute('href', /^https:\/\/business\.facebook\.com\/billing_hub\//);
  await expect(billing).toHaveAttribute('target', '_blank');
  await settle(page);
  await shoot(page, '6-ad-account-payment-failed');

  await card.getByRole('button', { name: 'Make the spending limit nearly reached' }).click();
  await expect(seen(page, 'Close to the account spending limit', { exact: true })).toBeVisible();
  await expect(seen(page, /85% of the limit set in Meta is spent\. \$15\.00 left\./).first()).toBeVisible();
  await settle(page);
  await shoot(page, '7-ad-account-near-limit');
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const audit = await auditLayout(page, testInfo, `ad-account-payment-${width}`);
    expect(audit.issues, `layout at ${width}`).toEqual([]);
  }

  await card.getByRole('button', { name: 'Payments fine' }).click();
  await expect(seen(page, 'Close to the account spending limit', { exact: true })).toHaveCount(0);
});

test('an apply page on the study turns its ads into link ads with a campaign code and results (API PR #86)', async ({ page }) => {
  // NRC-63: Vishnu's three checks in simulation: a rejected host, a link ad, and an ad without a link.
  await signInAt(page, '/marketing/ads/accounts', 'admin');
  const settings = page.getByLabel('Study ad settings');
  const apply = settings.getByRole('textbox', { name: /Apply page/ });
  await apply.fill('https://not-allowed.example.com/study');
  await settings.getByRole('button', { name: 'Save settings' }).click();
  await expect(seen(page, 'This apply link is not on an allowed site').first()).toBeVisible();
  await apply.fill('https://apply.example.org/studies/sim-study-a');
  await settings.getByRole('button', { name: 'Save settings' }).click();
  await expect(seen(page, 'Study ad settings saved').first()).toBeVisible();

  await visit(page, '/marketing/ads/new');
  await page.getByRole('row').filter({ hasText: 'Can run as an ad' }).first().getByRole('button', { name: 'Choose' }).click();
  await page.getByRole('textbox', { name: /Study site/ }).fill('sim-doral');
  await page.getByRole('textbox', { name: /Budget a day/ }).fill('25');
  await page.getByRole('button', { name: 'Create paused ad' }).click();
  await expect(page).toHaveURL(/\/marketing\/ads\/runs\/sim-adrun-/);
  const details = page.getByLabel('Ad run details');
  await expect(details.getByRole('link', { name: 'https://apply.example.org/studies/sim-study-a' })).toBeVisible();
  await expect(details.getByText(/^nrc-/)).toBeVisible();
  await expect(page.getByLabel('Results').getByText(/No figures yet/)).toBeVisible();

  // An ad from before the apply page has no link; once it runs, its figures show.
  await visit(page, '/marketing/ads/runs/sim-adrun-0008');
  await expect(page.getByLabel('Ad run details').getByText('No link: the ad promotes the post for engagement')).toBeVisible();
  await page.getByRole('button', { name: 'Activate' }).click();
  await expect(seen(page, 'Running').first()).toBeVisible();
  const figures = page.getByLabel('Ad results');
  await expect(figures.getByText('$10.35')).toBeVisible();
  await expect(figures.getByText(/31 · 1\.4% of impressions/)).toBeVisible();
  await expect(figures.getByText(/Not known yet/)).toBeVisible();
  await settle(page);
  await shoot(page, '6-ad-results');
});

// Vishnu's review of web PR #26, on Dinesh's API PR #96: Meta refused the stop for good after an
// activation it never confirmed (activated_at null). The ad may still spend, so Pause stays; the
// operator action says to pause it in Meta Ads Manager first, then Pause again settles it.
test('a refused pause keeps Pause, says what the operator does, and Pause again settles it', async ({ page }) => {
  await signInAt(page, '/marketing/ads/runs/sim-adrun-0032', 'admin');
  await expect(seen(page, 'Pause this ad in Meta Ads Manager, then press Pause again')).toBeVisible();
  await readMore(page);
  await expect(seen(page, /Meta: \(#200\) Permissions error/)).toBeVisible();
  // The worker stopped retrying: nothing says the page updates by itself.
  await expect(page.getByText('A change is being sent to Meta')).toHaveCount(0);

  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(seen(page, 'Ad paused')).toBeVisible();
  await expect(seen(page, 'Pause this ad in Meta Ads Manager, then press Pause again')).toHaveCount(0);
});
