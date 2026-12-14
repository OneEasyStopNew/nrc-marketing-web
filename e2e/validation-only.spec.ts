import { expect, test, type Page } from '@playwright/test';
import { lightTheme, seen, signInAt } from './helpers';

/**
 * Checking a client's existing post without generating anything (NRC-40), in simulation mode on the
 * client-creatives contract (api/clientCreatives.ts). Files are NRC-3 uploads of the post's study and
 * carry the release answers, asked once per post. The fake checker reads the caption and the
 * disclosure; each image gets its own image check (API #99), and video checks answer "not available" until
 * the backend has them.
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const file = (name: string, mimeType: string) => ({ name, mimeType, buffer: Buffer.from('placeholder') });
const caption = (page: Page) => page.getByRole('textbox', { name: /^Caption/ });
const pick = (page: Page) => page.locator('input[type=file]').first();
/** Paid generation requests the fake API holds; checking must never add one. */
const jobs = (page: Page) => page.evaluate(() => (JSON.parse(sessionStorage.getItem('nrc.sim.jobs') ?? '[]') as unknown[]).length);

const FAILING = 'Join our research study. Results guaranteed for adults.';
const PASSING = 'Join our research study for adults. [Required disclosure placeholder: this is a research study.]';

test('the creator picks "Check a post I already have" from Create and sees no brief or generation step', async ({ page }) => {
  await signInAt(page, '/marketing/create', 'creator');
  await page.getByRole('button', { name: 'Create post', exact: true }).click();
  await page.getByRole('menuitem', { name: /Check a post I already have/ }).click();
  await expect(page).toHaveURL(/\/marketing\/create\/check$/);
  await expect(seen(page, 'Checking only, nothing is generated')).toBeVisible();
  await expect(page.getByRole('textbox', { name: /^Brief/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Generate/ })).toHaveCount(0);
});

test('files wait for the release answers, then a failing post shows what blocks it and what is not checked yet', async ({ page }) => {
  await signInAt(page, '/marketing/create/check', 'creator');
  await caption(page).fill(FAILING);

  // No file is uploaded before the people question is answered.
  await pick(page).setInputFiles(file('banner.png', 'image/png'));
  await expect(seen(page, /Answer the questions about people in the files first/)).toBeVisible();
  await page.getByRole('radio', { name: 'No', exact: true }).check();
  await pick(page).setInputFiles(file('banner.png', 'image/png'));
  await expect(seen(page, 'Ready', { exact: true })).toBeVisible();
  // The answers are fixed while there are files.
  await expect(page.getByRole('radio', { name: 'Yes', exact: true })).toBeDisabled();

  await page.getByRole('button', { name: 'Save and check' }).click();
  await expect(page).toHaveURL(/\/marketing\/create\/check\/[^/]+$/);
  await expect(page.getByRole('list', { name: 'What keeps the post from being ready' })).toBeVisible({ timeout: 15_000 });
  const parts = page.getByRole('list', { name: 'Parts of the check' });
  await expect(parts.getByText('Image 1: passed.')).toBeVisible();
  // Suggestions and paid regeneration say why they are off.
  await expect(seen(page, 'Correction proposals (NRC-11) are not available yet.')).toBeVisible();
  await page.getByRole('button', { name: 'Regenerate (paid)' }).click();
  await expect(page.getByRole('dialog').getByText('Paid regeneration is not available yet. Replace the media by hand.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download post and report' }).click();
  expect((await download).suggestedFilename()).toBe('check-report-v1.html');
  expect(await jobs(page)).toBe(0);
});

test('the caption is edited by hand into version 2, checked, and the older version can be compared and used again', async ({ page }) => {
  await signInAt(page, '/marketing/create/check', 'creator');
  await caption(page).fill(FAILING);
  await page.getByRole('button', { name: 'Save and check' }).click();
  await expect(page.getByRole('list', { name: 'What keeps the post from being ready' })).toBeVisible({ timeout: 15_000 });

  await page.getByRole('button', { name: 'Edit by hand' }).click();
  await caption(page).fill(PASSING);
  await page.getByRole('button', { name: 'Save as version 2' }).click();
  // A manual replacement is checked in the same request.
  const versions = page.getByRole('list', { name: 'Saved versions, newest first' });
  await expect(versions.getByRole('listitem')).toHaveCount(2, { timeout: 15_000 });
  await expect(versions.getByRole('listitem').first().getByText('Current', { exact: true })).toBeVisible();
  await expect(page.getByRole('list', { name: 'What keeps the post from being ready' })).toHaveCount(0, { timeout: 15_000 });

  await page.getByRole('button', { name: 'Compare version 1 with version 2' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('deletion').first()).toContainText('guaranteed');
  await dialog.getByRole('button', { name: 'Use version 1' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(versions.getByRole('listitem')).toHaveCount(3, { timeout: 15_000 });
  expect(await jobs(page)).toBe(0);
});

test('a video post is never passed: its checks are not available yet', async ({ page }) => {
  await signInAt(page, '/marketing/create/check', 'creator');
  await caption(page).fill(PASSING);
  await page.getByRole('radio', { name: 'No', exact: true }).check();
  await pick(page).setInputFiles(file('study-reel.mp4', 'video/mp4'));
  await expect(seen(page, 'Ready', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Save and check' }).click();
  const parts = page.getByRole('list', { name: 'Parts of the check' });
  await expect(parts).toBeVisible({ timeout: 15_000 });
  await expect(parts.getByText(/NRC-9/).first()).toBeVisible();
  await expect(seen(page, 'Ready for a reviewer')).toHaveCount(0);
  expect(await jobs(page)).toBe(0);
});
