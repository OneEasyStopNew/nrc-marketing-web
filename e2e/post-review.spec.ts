import { expect, test } from '@playwright/test';
import { lightTheme, seen, signInAt } from './helpers';

/**
 * The review page of one post (NRC-12), opened by its creative id because the backend has no
 * review queue: the reviewer picks the channel account, sees what blocks approval in the API's
 * own words, and records a decision that then shows in the history. Simulation mode.
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const POST = '/marketing/approvals/post/sim-cr-0001';

test('the reviewer picks an account, sees the blockers, and sends the post back with a reason', async ({ page }) => {
  await signInAt(page, POST, 'reviewer');
  // The reviewer belongs to two organisations: work in NRC.
  await page.getByRole('button', { name: 'NRC (simulation)' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Review post' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Approval status' }).getByText('Not reviewed yet')).toBeVisible();

  // No account yet: the API's blocker is shown and Approve is off, with the reason.
  await expect(seen(page, /Choose the channel account the post goes to/).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve', exact: true })).toHaveAttribute('aria-disabled', 'true');

  await page.getByRole('combobox', { name: /Channel account/ }).click();
  await page.getByRole('option').first().click();
  await expect(page).toHaveURL(/\?account=/);
  // The account is set, so that blocker goes; the checks this version has not had yet stay.
  await expect(seen(page, /has no validation yet/).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve', exact: true })).toHaveAttribute('aria-disabled', 'true');

  await page.getByRole('button', { name: 'Request changes', exact: true }).click();
  await page.getByRole('textbox', { name: /^Reason/ }).fill('Name the study site in the caption.');
  await page.getByRole('button', { name: 'Send back for changes' }).click();
  await expect(seen(page, 'Changes requested').first()).toBeVisible();

  const history = page.getByRole('region', { name: 'Decision history' });
  await expect(history.getByText('Changes requested')).toBeVisible();
  await expect(history.getByText('Name the study site in the caption.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Approval status' }).getByText('Changes requested')).toBeVisible();
});

test('a creator cannot open the review page', async ({ page }) => {
  await signInAt(page, POST, 'creator');
  await expect(page.getByRole('heading', { name: 'Not available with your role' })).toBeVisible();
});
