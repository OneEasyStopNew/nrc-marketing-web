import { expect, test } from '@playwright/test';
import { IN_DEVELOPMENT_IN_SIM as IN_DEVELOPMENT, lightTheme, seen, signInAt } from './helpers';

/**
 * NRC-65 (API PR #89): in one-person mode the only login, holding every capability, acts alone.
 * It may approve its own post and activate its own ad; everyone else still needs a second person.
 * The "One-person mode" simulation login is the Marketing administrator in that mode.
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

test('a person acting alone is not told someone else must approve their own post', async ({ page }) => {
  test.skip(IN_DEVELOPMENT.approvals, 'approvals are in development (config/inDevelopment.ts)');
  // sim-cr-0005 was written by the administrator.
  await signInAt(page, '/marketing/approvals/post/sim-cr-0005', 'solo');
  await expect(page.getByRole('heading', { level: 1, name: 'Review post' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve', exact: true })).toBeVisible();
  await expect(page.getByText('You made this post, so someone else must approve it.')).toHaveCount(0);
});

test('a person acting alone activates the ad they created', async ({ page }) => {
  // sim-adrun-0031 was created by the administrator and never ran.
  await signInAt(page, '/marketing/ads/runs/sim-adrun-0031', 'solo');
  await expect(seen(page, 'Paused, waiting for activation').first()).toBeVisible();
  await expect(page.getByText('Waiting for a second person')).toHaveCount(0);
  await page.getByRole('button', { name: 'Activate' }).click();
  await expect(seen(page, 'Running').first()).toBeVisible();
});

test('outside one-person mode the same person still waits for a second person', async ({ page }) => {
  await signInAt(page, '/marketing/ads/runs/sim-adrun-0031', 'admin');
  await expect(seen(page, 'Waiting for a second person').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Activate' })).toHaveCount(0);
});
