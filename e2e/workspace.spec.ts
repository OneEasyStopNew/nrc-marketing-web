import { expect, test, type Page } from '@playwright/test';
import { lightTheme, navOf, openNav, seen, settle, signInAgain, signInAt } from './helpers';
import { IN_DEVELOPMENT_IN_SIM as IN_DEVELOPMENT } from './helpers';

/**
 * Role dashboards and the workspace pages (approvals, publications, rules,
 * team, media, accounts) in simulation. The workspace endpoints are proposed
 * contracts (docs/contracts/workspace.md); these tests pin the behaviour the
 * UI promises, including the rules the server must also enforce.
 */

test.beforeEach(async ({ page }) => { await lightTheme(page); });

const h1 = (page: Page) => page.getByRole('heading', { level: 1 });
const section = (page: Page, name: string) => page.getByRole('heading', { level: 2, name, exact: true });
const nav = navOf;

async function asReviewerInNrc(page: Page, path: string) {
  await signInAt(page, path, 'reviewer');
  await page.locator('li button', { hasText: 'NRC (simulation)' }).click();
  await settle(page);
}

test('each role gets its own dashboard and only its own sections', async ({ page }) => {
  test.skip(IN_DEVELOPMENT.dashboards, 'the role dashboards are in development (config/inDevelopment.ts)');
  await signInAt(page, '/marketing', 'creator');
  await expect(h1(page)).toHaveText(/^Welcome, /);
  await expect(section(page, 'Your drafts')).toBeVisible();
  await expect(section(page, 'Review queue')).toHaveCount(0);
  await expect(section(page, 'Publishing')).toHaveCount(0);
  await openNav(page);
  await expect(nav(page).getByRole('link', { name: 'Team', exact: true })).toHaveCount(0);

  await signInAt(page, '/marketing', 'publisher');
  await expect(section(page, 'Publishing')).toBeVisible();
  await expect(section(page, 'Your drafts')).toHaveCount(0);
  await openNav(page);
  await expect(nav(page).getByRole('link', { name: 'Publications', exact: true })).toBeVisible();

  await signInAt(page, '/marketing', 'policy-admin');
  await expect(section(page, 'Policy rulebooks')).toBeVisible();
  await expect(section(page, 'Publishing')).toHaveCount(0);

  await signInAt(page, '/marketing', 'admin');
  for (const name of ['Organisation overview', 'Your drafts', 'Review queue', 'Policy rulebooks', 'Publishing', 'Recent activity']) {
    await expect(section(page, name)).toBeVisible();
  }
  await openNav(page);
  await expect(nav(page).getByRole('link', { name: 'Team', exact: true })).toBeVisible();
});

test('a reviewer opens a post from the queue; a reason is required to send it back, and it moves to Decided', async ({ page }) => {
  test.skip(IN_DEVELOPMENT.approvals, 'approvals are in development (config/inDevelopment.ts)');
  await asReviewerInNrc(page, '/marketing/approvals');
  await expect(h1(page)).toHaveText('Approvals');
  // Reviews have no due date yet (due_at is always null), so the queue has no Due column.
  await expect(page.getByRole('columnheader', { name: /^Due/ })).toHaveCount(0);
  await page.getByRole('link', { name: 'sim-cr-0005 · version 4' }).click();
  await expect(page).toHaveURL(/\/marketing\/approvals\/post\/sim-cr-0005$/);
  await expect(h1(page)).toHaveText('Review post');

  await page.getByRole('button', { name: 'Request changes', exact: true }).click();
  await page.getByRole('button', { name: 'Send back for changes' }).click();
  await expect(seen(page, /^Say what needs to change/)).toBeVisible();
  await page.getByRole('textbox', { name: /^Reason/ }).fill('Name the study site in the caption.');
  await page.getByRole('button', { name: 'Send back for changes' }).click();
  await expect(seen(page, 'Changes requested').first()).toBeVisible();

  await (await openNav(page)).getByRole('link', { name: 'Approvals', exact: true }).click();
  await page.getByRole('tab', { name: /Decided/ }).click();
  await expect(page.getByRole('row').filter({ hasText: 'sim-cr-0005 · version 4' }).getByText('Changes requested', { exact: true }).first()).toBeVisible();
});

test('nobody can approve their own post', async ({ page }) => {
  test.skip(IN_DEVELOPMENT.approvals, 'approvals are in development (config/inDevelopment.ts)');
  // sim-cr-0005 was written by the administrator.
  await signInAt(page, '/marketing/approvals/post/sim-cr-0005', 'admin');
  await expect(seen(page, 'You made this post, so someone else must approve it.').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve', exact: true })).toHaveAttribute('aria-disabled', 'true');
});

test('approve is not offered when validation did not pass', async ({ page }) => {
  test.skip(IN_DEVELOPMENT.approvals, 'approvals are in development (config/inDevelopment.ts)');
  await asReviewerInNrc(page, '/marketing/approvals/post/sim-cr-0004');
  await expect(page.getByRole('button', { name: 'Approve', exact: true })).toHaveAttribute('aria-disabled', 'true');
});

test('a publisher queues an approved post; it is never shown as published', async ({ page }) => {
  test.skip(IN_DEVELOPMENT.publishingPlanner, 'the publishing planner is in development (config/inDevelopment.ts)');
  await signInAt(page, '/marketing/publications/planner', 'publisher');
  await expect(h1(page)).toHaveText('Publishing planner');
  await page.getByRole('button', { name: 'Schedule a post' }).click();
  const dialog = page.getByRole('dialog', { name: 'Schedule a post' });

  await dialog.getByRole('button', { name: 'Schedule post' }).click();
  await expect(seen(page, 'Choose an approved version.')).toBeVisible();
  await expect(seen(page, 'Choose a social set.')).toBeVisible();

  await dialog.getByRole('combobox', { name: /Approved version/ }).click();
  await page.getByRole('option', { name: /sim-cr-0001 · version 3/ }).click();
  await dialog.getByRole('combobox', { name: /Social set/ }).click();
  await page.getByRole('option', { name: /NRC US/ }).click();
  // Accounts that cannot publish are not selectable.
  await expect(dialog.getByRole('checkbox', { name: /NRC Community/ })).toBeDisabled();
  await dialog.getByRole('checkbox', { name: /^nrc_research_sim$/ }).check();
  await dialog.getByRole('radio', { name: 'As soon as possible' }).check();
  await dialog.getByRole('button', { name: 'Queue post' }).click();
  await expect(seen(page, 'Post queued')).toBeVisible();
  await expect(dialog).toHaveCount(0);
  // The new post heads the upcoming list (as soon as possible), marked Queued. Not the Status filter's own option.
  await expect(page.getByRole('row').filter({ hasText: 'As soon as possible' }).getByRole('cell', { name: 'Queued' }).first()).toBeVisible();
});

test('an administrator invites someone and changes roles; a role is always required', async ({ page }) => {
  test.skip(IN_DEVELOPMENT.team, 'team management is in development (config/inDevelopment.ts)');
  await signInAt(page, '/marketing/team', 'admin');
  await expect(h1(page)).toHaveText('Team');
  await page.getByRole('button', { name: 'Invite someone' }).click();
  const dialog = page.getByRole('dialog', { name: 'Invite someone' });
  await dialog.getByRole('textbox', { name: /^Name/ }).fill('Placeholder Person');
  await dialog.getByRole('textbox', { name: /^Work email/ }).fill('not-an-email');
  await dialog.getByRole('button', { name: 'Send invitation' }).click();
  await expect(seen(page, 'Enter a valid email address.')).toBeVisible();

  await dialog.getByRole('textbox', { name: /^Work email/ }).fill('placeholder.person@example.test');
  await dialog.getByRole('checkbox', { name: /Creator/ }).uncheck();
  await dialog.getByRole('button', { name: 'Send invitation' }).click();
  await expect(seen(page, 'Choose at least one role.')).toBeVisible();
  await dialog.getByRole('checkbox', { name: /Reviewer/ }).check();
  await dialog.getByRole('button', { name: 'Send invitation' }).click();
  await expect(seen(page, 'Placeholder Person invited')).toBeVisible();

  await page.getByRole('tab', { name: /Invited/ }).click();
  await expect(seen(page, 'placeholder.person@example.test')).toBeVisible();
});

test('pages outside the role are refused, not hidden behind a blank screen', async ({ page }) => {
  await signInAt(page, '/marketing/team', 'creator');
  await expect(seen(page, 'Not available with your role')).toBeVisible();
  await signInAt(page, '/marketing/rules/rulebooks', 'publisher');
  await expect(seen(page, 'Not available with your role')).toBeVisible();
});

test('media and connected accounts show their fixtures and what needs fixing', async ({ page }) => {
  test.skip(IN_DEVELOPMENT.accounts || IN_DEVELOPMENT.mediaVideo, 'connected accounts and video are in development (config/inDevelopment.ts)');
  await signInAt(page, '/marketing/media', 'creator');
  await expect(h1(page)).toHaveText('Media');
  await expect(page.getByRole('button', { name: 'Upload' }).or(page.getByRole('button', { name: /Upload/ })).first()).toBeVisible();

  await signInAt(page, '/marketing/integrations', 'admin');
  await expect(h1(page)).toHaveText('Connected accounts');
  await expect(seen(page, 'Access expired on 2 Nov 2026. Reconnect to publish again.')).toBeVisible();
  await page.getByRole('button', { name: /^Reconnect NRC Community/ }).click();
  // The simulated Meta login sends the browser straight back, and the person signs in again.
  await signInAgain(page, 'admin');
  await expect(seen(page, 'Account reconnected')).toBeVisible();
});

test('features that are not planned yet show the in-development screen, not dummy data', async ({ page }) => {
  const inDevelopment = (feature: string) => page.getByRole('heading', { name: `In development: ${feature}` });

  // Home: while the role dashboards wait, Home opens on the sections this login may use (NRC-57).
  await signInAt(page, '/marketing', 'admin');
  if (IN_DEVELOPMENT.dashboards) await expect(page.getByRole('region', { name: 'Start here' })).toBeVisible();

  // Whole pages. Each is opened directly (simulation signs in again on every load).
  for (const [path, title, feature, on] of [
    ['/marketing/team', 'Team', 'Team management', IN_DEVELOPMENT.team],
    ['/marketing/approvals', 'Approvals', 'Approvals', IN_DEVELOPMENT.approvals],
    ['/marketing/publications/planner', 'Publishing planner', 'The publishing planner', IN_DEVELOPMENT.publishingPlanner],
    ['/marketing/integrations', 'Connected accounts', 'Connected accounts', IN_DEVELOPMENT.accounts],
  ] as const) {
    if (!on) continue;
    await signInAt(page, path, 'admin');
    await expect(h1(page)).toHaveText(title);
    await expect(inDevelopment(feature)).toBeVisible();
  }

  // Media: the Videos filter and Upload.
  await signInAt(page, '/marketing/media', 'admin');
  await expect(h1(page)).toHaveText('Media');
  if (IN_DEVELOPMENT.mediaVideo) {
    await page.getByText('Videos', { exact: true }).click();
    await expect(inDevelopment('Video')).toBeVisible();
  }
  if (IN_DEVELOPMENT.mediaRemove) {
    await page.getByRole('button', { name: /Open details$/ }).first().locator('xpath=..').click();
    await page.getByRole('button', { name: 'Remove from library' }).click();
    await expect(page.getByRole('dialog').getByRole('heading', { name: 'In development: Remove from library' })).toBeVisible();
  }

});
