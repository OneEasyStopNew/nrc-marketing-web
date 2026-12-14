import { expect, test, type Page } from '@playwright/test';
import { infoTip, lightTheme, seen, signInAt } from './helpers';

/**
 * The reviewer queue as the tickets describe it (NRC-12 next action REVIEW,
 * NRC-23 reviewer queue), in simulation: there is no "submit". Once every check
 * of the current version passed, the draft is waiting for review by itself; the
 * reviewer decides on that exact version; the creator sees the result; an edit
 * makes the request out of date. The queue is POST /approvals/search; a row opens the post's
 * review page (/marketing/approvals/post/:id), where the decision is recorded (POST /approvals).
 */

test.setTimeout(120_000);
let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const status = (page: Page, word: string) => page.getByRole('region', { name: /^Checks for version/ })
  .locator('xpath=ancestor::*[@data-card][1]').getByText(word, { exact: true });

async function validateAndComeBack(page: Page) {
  await page.getByRole('button', { name: /^Validate version \d+$/ }).click();
  await expect(page).toHaveURL(/\/checks\//);
  await expect(seen(page, 'Validation finished').first()).toBeAttached({ timeout: 20_000 });
  await page.getByRole('link', { name: 'Back to the draft' }).click();
  await expect(page).toHaveURL(/\/marketing\/create\/[^/]+$/);
}

/** From the queue to the post's review page, with the channel account the approval covers. */
async function openFromQueue(page: Page, id: string) {
  await signInAt(page, '/marketing/approvals', 'reviewer');
  const org = page.locator('li button', { hasText: 'NRC (simulation)' });
  if (await org.count()) await org.click();
  await page.getByRole('link', { name: new RegExp(`^${id} · version 1`) }).click();
  await expect(page).toHaveURL(new RegExp(`/marketing/approvals/post/${id}`));
  await expect(page.getByRole('heading', { level: 1, name: 'Review post' })).toBeVisible();
  await page.getByRole('combobox', { name: /Channel account/ }).click();
  await page.getByRole('option').first().click();
  // Several accounts may be chosen, so the picker stays open (a bottom sheet on phones): close it.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/\?account=/);
}

/** A draft whose brief, caption and image all passed: it goes to review by itself. Returns its address. */
async function draftThatPasses(page: Page): Promise<string> {
  await signInAt(page, '/marketing/create', 'creator');
  await page.getByRole('textbox', { name: /^Brief/ }).fill('A calm clinic waiting room where a nurse welcomes an adult visitor, for a research study post.');
  await page.getByRole('textbox', { name: /^Caption/ }).fill('Thinking about joining a research study? Talk to the study team to learn more.');
  await page.getByRole('button', { name: 'Create draft' }).click();
  await expect(page).toHaveURL(/\/marketing\/create\/[^/]+$/, { timeout: 15_000 });
  const draft = new URL(page.url()).pathname;
  // Brief and caption first: nothing goes to review while the image is missing.
  await validateAndComeBack(page);
  await expect(status(page, 'Draft for review')).toBeVisible();
  await page.getByRole('button', { name: 'Generate image' }).click();
  await expect(seen(page, 'Image ready').first()).toBeVisible({ timeout: 30_000 });
  await validateAndComeBack(page);
  await expect(status(page, 'Waiting for review')).toBeVisible({ timeout: 15_000 });
  return draft;
}

test('a draft whose every check passed waits for review by itself; the reviewer approves; the creator sees it', async ({ page }) => {
  const draft = await draftThatPasses(page);
  const id = draft.split('/').pop()!;

  await openFromQueue(page, id);
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await page.getByRole('button', { name: 'Record decision' }).click();
  await expect(seen(page, 'Version 1 approved')).toBeVisible();
  // The queue reads the same decision.
  await page.getByRole('link', { name: 'Back to the queue' }).click();
  await page.getByRole('tab', { name: /^Decided/ }).click();
  await expect(page.getByRole('row').filter({ hasText: `${id} · version 1` }).getByText('Approved', { exact: true })).toBeVisible();

  await signInAt(page, draft, 'creator');
  await expect(status(page, 'Approved')).toBeVisible({ timeout: 10_000 });
});

test('changes requested reach the creator; an edit makes the request out of date', async ({ page }) => {
  const draft = await draftThatPasses(page);
  const id = draft.split('/').pop()!;

  await openFromQueue(page, id);
  await page.getByRole('button', { name: 'Request changes', exact: true }).click();
  await page.getByRole('textbox', { name: /^Reason/ }).fill('Name the study site in the caption.');
  await page.getByRole('button', { name: 'Send back for changes' }).click();
  await expect(seen(page, 'Changes requested').first()).toBeVisible();

  await signInAt(page, draft, 'creator');
  await expect(status(page, 'Changes requested')).toBeVisible({ timeout: 10_000 });
  await expect(seen(page, 'The reviewer said: “Name the study site in the caption.” Edit the draft, then validate the new version.')).toBeVisible();
  await page.getByRole('textbox', { name: /^Caption/ }).fill('Thinking about joining a research study at Site 1? Talk to the study team to learn more.');
  await expect(page.getByRole('status').filter({ hasText: 'Saved · version 2' })).toBeVisible({ timeout: 10_000 });
  await expect(status(page, 'Draft for review')).toBeVisible({ timeout: 10_000 });
  await expect(await infoTip(page, 'About status')).toContainText('Version 1 went to review. This version goes too once all its checks pass.');
});
