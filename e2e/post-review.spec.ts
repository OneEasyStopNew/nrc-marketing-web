import { expect, test, type Page } from '@playwright/test';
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

/** A draft whose image check read some words with low OCR confidence, opened for review with an account chosen. */
async function unclearDraftUnderReview(page: Page, caption: string) {
  await simTools(page);
  await signInAt(page, '/marketing/create', 'creator');
  await page.getByRole('textbox', { name: /^Brief/ }).fill('A calm clinic waiting room where a nurse welcomes an adult visitor, for a research study post.');
  await page.getByRole('textbox', { name: /^Caption/ }).fill(caption);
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
  return id;
}

/**
 * Gap acknowledgements (Dinesh's PR 70): an image check that read some words with low OCR
 * confidence holds the post at NEEDS_REVIEW; the reviewer looks at the image, writes what they
 * checked, and only then may approve. The note is kept with the approval.
 */
test('unclear words on the image need a note from the reviewer before Approve', async ({ page }) => {
  test.setTimeout(120_000);
  await unclearDraftUnderReview(page, 'Thinking about joining a research study? Talk to the study team to learn more.');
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

/**
 * "Post for ad?" (Dinesh's PR 81): asked with every approval, No by default. The reviewer says Yes
 * and gives the IRB reference; the history repeats it and the queue marks the post "For ad".
 */
test('the reviewer approves a post for an ad with its IRB reference, and the queue marks it For ad', async ({ page }) => {
  test.setTimeout(120_000);
  const caption = 'Curious about research studies near you? Ask the study team how taking part works.';
  await unclearDraftUnderReview(page, caption);
  const look = page.getByRole('region', { name: 'Parts of the image to look at' });
  await look.getByRole('textbox', { name: /What you checked/ }).fill('The words read "Join our study" and match the approved caption.');

  const ad = page.getByRole('region', { name: 'Post for ad' });
  await expect(ad.getByRole('textbox', { name: 'IRB reference' })).toHaveCount(0);
  await ad.getByRole('radio', { name: 'Yes' }).click();
  await ad.getByRole('textbox', { name: 'IRB reference' }).fill('SIM-IRB-0042');
  await ad.getByRole('textbox', { name: 'Board name' }).fill('Simulation Review Board');

  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await page.getByRole('button', { name: 'Record decision' }).click();
  await expect(seen(page, 'Version 1 approved')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Decision history' })
    .getByText('Post for ad: yes. IRB reference SIM-IRB-0042, board Simulation Review Board.')).toBeVisible();

  // In-app link: a full reload would sign out, because the session lives in memory only.
  await page.getByRole('link', { name: 'Back to the queue' }).click();
  await expect(page).toHaveURL(/\/marketing\/approvals$/);
  await page.getByRole('tab', { name: /^Decided/ }).click();
  await page.getByRole('searchbox', { name: 'Search the queue' }).fill('Curious about research studies');
  await expect(page.getByRole('region', { name: 'Review queue' }).getByText('For ad').first()).toBeVisible();
});

/**
 * An API from before #81 (Vishnu's review of web PR #23). Real builds do not ask "Post for ad?"
 * until #81 ships (config/inDevelopment.ts, postForAd); these tests prove that a web build which
 * does ask still never shows a silently lost ad choice as a success. The simulation answers like
 * the older API while sessionStorage holds the mode (mocks/api.ts, SIM_APPROVALS_API).
 */
async function approveForAdAgainst(page: Page, mode: 'before-81' | 'drops-ad', caption: string) {
  test.setTimeout(120_000);
  await page.addInitScript((m) => { try { sessionStorage.setItem('nrc.sim.approvalsApi', m); } catch { /* no storage here */ } }, mode);
  await unclearDraftUnderReview(page, caption);
  await page.getByRole('region', { name: 'Parts of the image to look at' })
    .getByRole('textbox', { name: /What you checked/ }).fill('The words read "Join our study" and match the approved caption.');
  const ad = page.getByRole('region', { name: 'Post for ad' });
  await ad.getByRole('radio', { name: 'Yes' }).click();
  await ad.getByRole('textbox', { name: 'IRB reference' }).fill('SIM-IRB-0077');
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await page.getByRole('button', { name: 'Record decision' }).click();
}

test('an API from before #81 refuses Post for ad: the reviewer sees nothing was recorded, not an approval', async ({ page }) => {
  await approveForAdAgainst(page, 'before-81', 'Thinking about joining a study? The study team can explain each step.');
  await expect(page.getByText('The decision was not recorded')).toBeVisible();
  await expect(page.getByText(/does not take "Post for ad" yet, so nothing was recorded/)).toBeVisible();
  await expect(seen(page, 'Version 1 approved')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Decision history' }).getByText(/^Post for ad: yes/)).toHaveCount(0);
});

test('an API that drops the ad answer: the page says the ad choice was not kept instead of a plain success', async ({ page }) => {
  await approveForAdAgainst(page, 'drops-ad', 'Wondering what a research study involves? Ask the study team about each visit.');
  await expect(page.getByText('Approved, but the ad choice was not kept')).toBeVisible();
  await expect(page.getByText(/Do not run this post as an ad/)).toBeVisible();
  await expect(seen(page, 'Version 1 approved')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Decision history' }).getByText(/^Post for ad: yes/)).toHaveCount(0);
});
