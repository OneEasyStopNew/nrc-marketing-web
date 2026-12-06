import { expect, test } from '@playwright/test';
import { lightTheme, seen, signInAt } from './helpers';

/**
 * Publishing an approved post (NRC-14, NRC-49), opened by its creative id because the backend has no
 * list of approved posts. Simulation mode: sim-cr-0003 was approved an hour ago; sim-cr-0005 was
 * approved 30 hours ago, so its approval has run out (the fake approval is valid for 24 hours).
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const EXPIRED_WORDS = 'Blocked: the approval has expired. Nothing was sent to Meta. Get a new approval.';

test('a publisher publishes an approved post now and sees it in the labelled simulator', async ({ page }) => {
  await signInAt(page, '/marketing/publications/publish/sim-cr-0003', 'publisher');
  await expect(page.getByRole('heading', { level: 1, name: 'Publish post' })).toBeVisible();
  // The approval covers one account: it is named, not chosen.
  const what = page.getByRole('region', { name: 'What will be published' });
  await expect(what.getByText('Version 2')).toBeVisible();
  await expect(what.getByText(/Facebook · /)).toBeVisible();
  // Simulator mode is said on screen.
  await expect(seen(page, 'Simulator mode').first()).toBeVisible();

  await page.getByRole('button', { name: 'Publish now' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Publication' })).toBeVisible();
  await expect(page).toHaveURL(/\/marketing\/publications\/item\//);
  // Sent to the simulator, never to Facebook: said in words, and no link to a real post.
  await expect(seen(page, 'Published in the simulator').first()).toBeVisible();
  await expect(seen(page, /Nothing was posted to Facebook/).first()).toBeVisible();
  const attempts = page.getByRole('region', { name: 'Attempts' });
  await expect(attempts.getByText('Attempt 1')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open the post on Facebook' })).toHaveCount(0);
});

test('an expired approval cannot be published: the form says so and links back to the review', async ({ page }) => {
  await signInAt(page, '/marketing/publications/publish/sim-cr-0005', 'admin');
  await expect(seen(page, EXPIRED_WORDS).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Publish now|Schedule post/ })).toHaveCount(0);
  await page.getByRole('link', { name: 'Open the review page' }).click();
  await expect(page).toHaveURL(/\/marketing\/approvals\/post\/sim-cr-0005/);
  await expect(page.getByRole('heading', { level: 1, name: 'Review post' })).toBeVisible();
});

test('a publication blocked because its approval expired says the same, and can be retried only after a new approval', async ({ page }) => {
  await signInAt(page, '/marketing/publications/item/sim-pub-n-blocked', 'publisher');
  await expect(page.getByRole('heading', { level: 1, name: 'Publication' })).toBeVisible();
  await expect(seen(page, EXPIRED_WORDS).first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'Attempts' }).getByText('Blocked')).toBeVisible();
  await page.getByRole('button', { name: 'Retry' }).click();
  // The approval is still expired, so the API refuses the retry with the same words and a reference.
  await expect(seen(page, EXPIRED_WORDS)).toHaveCount(2);
  await expect(seen(page, /^Reference sim-/)).toBeVisible();
});
