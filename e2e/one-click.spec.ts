import { expect, test, type Page } from '@playwright/test';
import { lightTheme, seen, signInAt } from './helpers';

/**
 * One "Validate version" for the brief, caption and image (NRC-7 one click,
 * Firoz's unmerged text-set API), in simulation mode. The checklist under the
 * button names what will be checked; the results open on one page with a card
 * per check, and a part the version does not have is a "Not given" card.
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const brief = (page: Page) => page.getByRole('textbox', { name: /^Brief/ });
const caption = (page: Page) => page.getByRole('textbox', { name: /^Caption/ });
const savedAt = (page: Page, version: number) => expect(page.getByRole('status').filter({ hasText: `Saved · version ${version}` })).toBeVisible({ timeout: 10_000 });
/** One of the three check cards on the results page, by its name (Brief, Caption or Image). */
const card = (page: Page, name: string) => page.getByRole('group', { name: 'Checks of this version' }).getByText(name, { exact: true });
const storedTextSets = (page: Page) =>
  page.evaluate(() => (JSON.parse(sessionStorage.getItem('nrc.sim.text-sets') ?? '[]') as unknown[]).length);

async function newDraft(page: Page) {
  await signInAt(page, '/marketing/create', 'creator');
  await brief(page).fill('Placeholder brief for a one click test, long enough to be assessed by the placeholder rules.');
  await page.getByRole('button', { name: 'Create draft' }).click();
  await expect(page).toHaveURL(/\/marketing\/create\/[^/]+$/);
}

test('the checklist names what Validate will check, and a missing caption or image is a "Not given" tab', async ({ page }) => {
  await newDraft(page);
  // Before validating: only the brief is given, and it has not been checked yet.
  await expect(page.getByRole('region', { name: /^Checks for version/ }).getByText('Brief', { exact: true })).toBeVisible();
  await expect(seen(page, 'Not run yet')).toBeVisible();
  await expect(page.getByRole('region', { name: /^Checks for version/ }).getByText('Caption', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('region', { name: /^Checks for version/ }).getByText('Image', { exact: true })).toHaveCount(0);
  // The old separate buttons are gone.
  await expect(page.getByRole('button', { name: 'Check caption' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Check image' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Validate version 1' }).click();
  await expect(page).toHaveURL(/\/marketing\/validation\/[^/]+\/checks\/[^/]+$/);
  await expect(page.getByRole('checkbox', { name: 'Caption: Not given' })).toHaveCount(1);
  await expect(page.getByRole('checkbox', { name: 'Image: Not given' })).toHaveCount(1);
  await expect(seen(page, 'Finished', { exact: true })).toBeVisible({ timeout: 15_000 });
  // The brief is the card in view, with its result on it.
  await expect(page.getByRole('checkbox', { name: /^Brief: (Passed checks|Failed|Needs review)$/ })).toBeChecked();

  await card(page, 'Caption').click();
  await expect(seen(page, 'No caption was given')).toBeVisible();

  // Back on the draft, the brief line has its result.
  await page.getByRole('link', { name: 'Back to the draft' }).click();
  await expect(page.getByRole('region', { name: /^Checks for version/ }).getByText('Brief', { exact: true })).toBeVisible();
  await expect(seen(page, /^(Passed|Failed|Needs review)$/).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'View results', exact: true })).toBeVisible();
});

test('a failing caption gets a labelled suggestion; "Use this" only fills the editor', async ({ page }) => {
  await newDraft(page);
  await caption(page).fill('A guaranteed cure for everyone.');
  await savedAt(page, 2);
  await expect(page.getByRole('region', { name: /^Checks for version/ }).getByText('Caption', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Validate version 2' }).click();
  await card(page, 'Caption').click();
  await expect(seen(page, 'Suggested rewrite')).toBeVisible({ timeout: 15_000 });
  await expect(seen(page, 'Simulated suggestion')).toBeVisible();

  await page.getByRole('button', { name: 'Use this' }).click();
  await expect(caption(page)).toHaveValue(/^\[Simulated rewrite\] A guaranteed cure for everyone\.$/);
  // Told once, and the new text saves as a new version that still needs validating.
  await expect(seen(page, 'Suggested rewrite put in the caption')).toHaveCount(1);
  await savedAt(page, 3);
  await expect(page.getByRole('button', { name: 'Validate version 3' })).toBeEnabled();
});

test('a double click starts one check of the version', async ({ page }) => {
  await newDraft(page);
  await page.getByRole('button', { name: 'Validate version 1' }).dblclick();
  await expect(page).toHaveURL(/\/checks\//);
  expect(await storedTextSets(page)).toBe(1);
});

test('the check cards stay short and the moving line under them is slim', async ({ page }) => {
  await newDraft(page);
  await page.getByRole('button', { name: 'Validate version 1' }).click();
  await expect(page).toHaveURL(/\/checks\//);
  const cards = page.getByRole('group', { name: 'Checks of this version' });
  await expect(cards).toBeVisible();
  const heightOf = (name: string) => cards.getByText(name, { exact: true })
    .evaluate((el) => el.closest('.astryx-selectable-card')?.getBoundingClientRect().height ?? 0);
  // One line of text and its padding, while checking and once the result is on the card.
  expect(await heightOf('Brief')).toBeGreaterThan(0);
  expect(await heightOf('Brief')).toBeLessThanOrEqual(52);
  await expect(seen(page, 'Finished', { exact: true })).toBeVisible({ timeout: 15_000 });
  for (const name of ['Brief', 'Caption', 'Image']) expect(await heightOf(name)).toBeLessThanOrEqual(52);
  // The line is there only while a check is going, so it may already be gone; when it is there, it is 3px.
  const line = page.getByRole('progressbar', { name: 'Validation is running' });
  if (await line.count()) expect((await line.boundingBox())?.height ?? 3).toBeLessThanOrEqual(4);
});
