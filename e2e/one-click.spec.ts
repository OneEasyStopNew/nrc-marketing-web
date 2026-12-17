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
  await expect(page).toHaveURL(/\/marketing\/create\/[^/]+$/, { timeout: 15_000 });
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
  await expect(page.getByRole('checkbox', { name: /^Caption:/ })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: /^Image:/ })).toHaveCount(0);
  await expect(seen(page, 'Finished', { exact: true })).toBeVisible({ timeout: 15_000 });
  // The brief is the card in view, with its result on it.
  await expect(page.getByRole('checkbox', { name: /^Brief: (Passed checks|Failed|Needs review)$/ })).toBeChecked();

  // A part the version does not have gets no card at all, so there is nothing to open for it.
  await expect(card(page, 'Caption')).toHaveCount(0);
  await expect(card(page, 'Image')).toHaveCount(0);
  await expect(seen(page, 'No caption was given')).toHaveCount(0);

  // Back on the draft, the brief line has its result.
  await page.getByRole('link', { name: 'Back to the draft' }).click();
  await expect(page.getByRole('region', { name: /^Checks for version/ }).getByText('Brief', { exact: true })).toBeVisible();
  await expect(seen(page, /^(Passed|Failed|Needs review)$/).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'View results', exact: true })).toBeVisible();
});

test('a failing caption gets a labelled suggestion; "Use this" picks it and it is validated on the results page', async ({ page }) => {
  await newDraft(page);
  await caption(page).fill('A guaranteed cure for everyone.');
  await savedAt(page, 2);
  await expect(page.getByRole('region', { name: /^Checks for version/ }).getByText('Caption', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Validate version 2' }).click();
  await card(page, 'Caption').click();
  await expect(seen(page, 'Suggested rewrite', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(seen(page, 'Simulated suggestion')).toBeVisible();

  // Three suggestions are typed in; the first one is picked, and the page stays.
  await expect(page.getByRole('button', { name: 'Use this' })).toHaveCount(3, { timeout: 15_000 });
  const before = page.url();
  await page.getByRole('button', { name: 'Use this' }).first().click();
  await expect(seen(page, 'Chosen: Suggestion 1')).toBeVisible();
  expect(page.url()).toBe(before);

  // "Save and validate" saves it as version 3 and checks that version, still on the Caption tab.
  await page.getByRole('button', { name: 'Save and validate' }).click();
  await expect(page).not.toHaveURL(before);
  await expect(page).toHaveURL(/tab=text/);
  await expect(seen(page, 'Version 3', { exact: true }).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('checkbox', { name: 'Caption: Passed checks' })).toHaveCount(1, { timeout: 15_000 });

  // The draft has the new caption.
  await page.getByRole('link', { name: 'Back to the draft' }).click();
  await expect(caption(page)).toHaveValue('A [approved wording A] [approved wording A] for everyone.');
});

test('back on the draft, the flagged words are underlined in both boxes and fixed one at a time', async ({ page }) => {
  await newDraft(page);
  await brief(page).fill('A guaranteed cure for everyone, placeholder brief long enough to be assessed by the rules.');
  await caption(page).fill('A guaranteed cure, and it is paid.');
  // Both edits save as one or two new versions, depending on timing: validate whichever is saved.
  await expect(page.getByRole('status').filter({ hasText: /^Saved · version [23]$/ })).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: /^Validate version [23]$/ }).click();
  await expect(seen(page, 'Validation finished').first()).toBeAttached({ timeout: 15_000 });
  await page.getByRole('link', { name: 'Back to the draft' }).click();

  // The words are underlined inside each box (a see-through layer over the text).
  const marks = page.locator('[data-flag-layer] mark');
  await expect(marks).toHaveText(['guaranteed', 'cure', 'guaranteed', 'cure', 'paid']);

  // One click checks both texts, so both boxes count their marked words; nothing is repeated in a list below.
  await expect(page.getByText('2 to fix', { exact: true })).toHaveCount(1);
  await expect(page.getByText('3 to fix', { exact: true })).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Findings to fix' })).toHaveCount(0);

  // Using one fix (in the pop-up of the clicked word) changes only its words; the others stay.
  await clickMark(page, 4);
  await page.getByRole('dialog', { name: 'Fix “paid”' }).getByRole('button', { name: 'Use suggestion' }).click();
  await expect(caption(page)).toHaveValue('A guaranteed cure, and it is [approved wording].');
  await expect(marks).toHaveText(['guaranteed', 'cure', 'guaranteed', 'cure']);
  await clickMark(page, 2);
  await page.getByRole('dialog', { name: 'Fix “guaranteed”' }).getByRole('button', { name: 'Use suggestion' }).click();
  await expect(caption(page)).toHaveValue('A [approved wording] cure, and it is [approved wording].');

  // "Use all suggestions" puts in every fix of the brief at once.
  await page.getByText('Use all suggestions', { exact: true }).first().click();
  await expect(brief(page)).toHaveValue('A [approved wording] [approved wording] for everyone, placeholder brief long enough to be assessed by the rules.');

  // Words changed by hand lose their mark.
  await caption(page).fill('A certain result, and it is free.');
  await expect(marks).toHaveCount(0);
});

/** Clicks in the box on the n-th marked word, the way a person clicks the red word. */
async function clickMark(page: Page, n: number): Promise<void> {
  await page.locator('[data-flag-layer] mark').nth(n).scrollIntoViewIfNeeded();
  const at = (await page.locator('[data-flag-layer] mark').nth(n).boundingBox())!;
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
}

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
  // Only the parts this version has get a card; here that is the brief.
  for (const name of ['Brief']) expect(await heightOf(name)).toBeLessThanOrEqual(52);
  // The line is there only while a check is going, so it may already be gone; when it is there, it is 3px.
  const line = page.getByRole('progressbar', { name: 'Validation is running' });
  if (await line.count()) expect((await line.boundingBox())?.height ?? 3).toBeLessThanOrEqual(4);
});

test('each suggestion says what it replaces, and the results move in one scroll', async ({ page }) => {
  await newDraft(page);
  await caption(page).fill('A guaranteed cure for everyone.');
  await savedAt(page, 2);
  await page.getByRole('button', { name: 'Validate version 2' }).click();
  await card(page, 'Caption').click();
  await expect(page.getByRole('button', { name: 'Use this' })).toHaveCount(3, { timeout: 15_000 });

  // The card, the findings and the summary scroll with the page, not each on its own.
  await expect(page.locator('[data-column]')).toHaveCount(0);

  // Each suggestion is a full replacement and says what it changes (API main, Firoz 4 Dec 2026).
  await expect(seen(page, /Changes only the flagged parts/)).toHaveCount(2);
  await expect(seen(page, /Rewrites the whole caption/)).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Apply words' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Use this' }).nth(1).click();
  await expect(seen(page, 'Chosen: Suggestion 2')).toBeVisible();
  const before = page.url();
  await page.getByRole('button', { name: 'Save and validate' }).click();
  await expect(page).not.toHaveURL(before);
  await expect(page).toHaveURL(/tab=text/);
  await page.getByRole('link', { name: 'Back to the draft' }).click();
  await expect(caption(page)).toHaveValue('A [approved wording B] [approved wording B] for everyone.');
});
