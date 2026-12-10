import { expect, test } from '@playwright/test';
import { lightTheme, seen, signInAt, simTools } from './helpers';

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
  // Several accounts may be chosen, so the picker stays open (a bottom sheet on phones): close it.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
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

/**
 * Gap acknowledgements (Dinesh's PR 70): an image check that read some words with low OCR
 * confidence holds the post at NEEDS_REVIEW; the reviewer looks at the image, writes what they
 * checked, and only then may approve. The note is kept with the approval.
 */
test('unclear words on the image need a note from the reviewer before Approve', async ({ page }) => {
  test.setTimeout(120_000);
  await simTools(page);
  await signInAt(page, '/marketing/create', 'creator');
  await page.getByRole('textbox', { name: /^Brief/ }).fill('A calm clinic waiting room where a nurse welcomes an adult visitor, for a research study post.');
  await page.getByRole('textbox', { name: /^Caption/ }).fill('Thinking about joining a research study? Talk to the study team to learn more.');
  await page.getByRole('button', { name: 'Create draft' }).click();
  await expect(page).toHaveURL(/\/marketing\/create\/[^/]+$/, { timeout: 15_000 });
  const id = new URL(page.url()).pathname.split('/').pop()!;
  const validate = async () => {
    await page.getByRole('button', { name: /^Validate version \d+$/ }).click();
    await expect(seen(page, 'Validation finished').first()).toBeAttached({ timeout: 20_000 });
    await page.getByRole('link', { name: 'Back to the draft' }).click();
    await expect(page).toHaveURL(/\/marketing\/create\/[^/]+$/);
  };
  await validate();
  await page.getByRole('button', { name: 'Generate image' }).click();
  await expect(seen(page, 'Image ready').first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Make the next image check find unclear words' }).click();
  await validate();

  await signInAt(page, `/marketing/approvals/post/${id}`, 'reviewer');
  const org = page.locator('li button', { hasText: 'NRC (simulation)' });
  if (await org.count()) await org.click();
  await page.getByRole('combobox', { name: /Channel account/ }).click();
  await page.getByRole('option').first().click();
  // Several accounts may be chosen, so the picker stays open (a bottom sheet on phones): close it.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const look = page.getByRole('region', { name: 'Parts of the image to look at' });
  await expect(look.getByText(/read below the minimum OCR confidence/)).toBeVisible();
  const approve = page.getByRole('button', { name: 'Approve', exact: true });
  await expect(approve).toHaveAttribute('aria-disabled', 'true');

  await look.getByRole('textbox', { name: /What you checked/ }).fill('The words read "Join our study" and match the approved caption.');
  await expect(approve).not.toHaveAttribute('aria-disabled', 'true');
  await approve.click();
  await page.getByRole('button', { name: 'Record decision' }).click();
  await expect(seen(page, 'Version 1 approved')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Decision history' }).getByText('Looked at the image: The words read "Join our study" and match the approved caption.')).toBeVisible();
});
