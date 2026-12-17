import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { auditLayout, lightTheme, seen, signInAt } from './helpers';

/**
 * Approving and publishing a checked client post (NRC-40 on Dinesh's API #99), in simulation mode:
 * the creator checks a post with an image until it is ready, a reviewer approves it on the same review
 * page as a generated post (reading the version's validation report instead of a prompt), and a
 * publisher publishes it. The calls name creative_kind client_creative.
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const PASSING = 'Join our research study for adults. [Required disclosure placeholder: this is a research study.]';
const banner = { name: 'banner.png', mimeType: 'image/png', buffer: Buffer.from('placeholder') };

/** The creator checks a caption and one image; the post ends ready for a reviewer. Returns its id. */
async function checkedPost(page: Page): Promise<string> {
  await signInAt(page, '/marketing/create/check', 'creator');
  await page.getByRole('textbox', { name: /^Caption/ }).fill(PASSING);
  await page.getByRole('radio', { name: 'No', exact: true }).check();
  await page.locator('input[type=file]').first().setInputFiles(banner);
  await expect(seen(page, 'Ready', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Save and check' }).click();
  await expect(page).toHaveURL(/\/marketing\/create\/check\/[^/]+$/);
  await expect(seen(page, 'Waiting for a reviewer').first()).toBeVisible({ timeout: 15_000 });
  return new URL(page.url()).pathname.split('/').pop()!;
}

/** The reviewer opens the client review page in NRC and picks a connected channel account (the first one has expired). */
async function openReview(page: Page, id: string) {
  await signInAt(page, `/marketing/approvals/client-post/${id}`, 'reviewer');
  // The reviewer belongs to two organisations: work in NRC when the picker asks.
  const org = page.getByRole('button', { name: 'NRC (simulation)' });
  const heading = page.getByRole('heading', { level: 1, name: 'Review post' });
  await expect(org.or(heading).first()).toBeVisible();
  if (await org.isVisible()) await org.click();
  await expect(heading).toBeVisible();
  await page.getByRole('combobox', { name: /Channel account/ }).click();
  await page.getByRole('option').filter({ hasNotText: /Expired|Reconnect|Revoked/ }).first().click();
  await expect(page).toHaveURL(/\?account=/);
  // Several accounts can be picked, so the list stays open; close it as a person would. On a phone it is a
  // sheet with a shade over the page, and the layout audit read the text under that shade as low contrast.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('combobox', { name: /Channel account/ })).toHaveAttribute('aria-expanded', 'false');
}

const audit = async (page: Page, testInfo: TestInfo, name: string) => {
  const r = await auditLayout(page, testInfo, name);
  expect(r.issues, `${name} layout issues`).toEqual([]);
};

test('a reviewer approves a checked client post and a publisher publishes it', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const id = await checkedPost(page);

  await openReview(page, id);
  await expect(seen(page, 'Checked client post').first()).toBeVisible();
  // No brief: the post was not generated. The version's validation report stands in for the runs.
  await expect(page.getByText('Brief', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('img', { name: 'Image uploaded for the checked post' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Evidence/ }).first()).toHaveAttribute('href', `/marketing/create/check/${id}`);
  await audit(page, testInfo, `client-review-${testInfo.project.name}`);

  const approve = page.getByRole('button', { name: 'Approve', exact: true });
  await expect(approve).not.toHaveAttribute('aria-disabled', 'true');
  await approve.click();
  await page.getByRole('button', { name: 'Record decision' }).click();
  await expect(page.getByRole('region', { name: 'Approval status' }).getByText('Approved')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Decision history' }).getByText('Approved')).toBeVisible();

  await signInAt(page, `/marketing/publications/publish/client/${id}`, 'publisher');
  await expect(page.getByRole('heading', { level: 1, name: 'Publish post' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'What will be published' }).getByText('Version 1')).toBeVisible();
  await audit(page, testInfo, `client-publish-${testInfo.project.name}`);
  await page.getByRole('button', { name: 'Publish now' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Publication' })).toBeVisible();
  await expect(seen(page, 'Published in the simulator').first()).toBeVisible();
});

test('a client post that is not checked yet cannot be approved, and says why', async ({ page }) => {
  await signInAt(page, '/marketing/create/check', 'creator');
  await page.getByRole('textbox', { name: /^Caption/ }).fill('Join our research study. Results guaranteed for adults.');
  await page.getByRole('button', { name: 'Save and check' }).click();
  await expect(page.getByRole('list', { name: 'What keeps the post from being ready' })).toBeVisible({ timeout: 15_000 });
  const id = new URL(page.url()).pathname.split('/').pop()!;

  await openReview(page, id);
  await expect(seen(page, /The validation report did not pass/).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve', exact: true })).toHaveAttribute('aria-disabled', 'true');
});

test('the client review page in dark mode', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'dark mode is checked at desktop width');
  test.setTimeout(90_000);
  await page.addInitScript(() => { try { localStorage.setItem('theme', 'dark'); } catch { /* opaque-origin frame */ } });
  const id = await checkedPost(page);
  await openReview(page, id);
  await audit(page, testInfo, 'client-review-dark');
});
