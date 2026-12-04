import { expect, test, type Page } from '@playwright/test';
import { lightTheme, seen, signInAt } from './helpers';

/**
 * The words on the image (the Create post design, 2 Dec 2026), in simulation:
 * asked in "Write the post", saved with the version, checked by the same one
 * Validate as the brief and caption, and shown on the results page like them.
 * Saving and checking them are frontend proposals until Dinesh's NRC-2 and
 * Firoz's text sets support them (config/inDevelopment.ts, imageTextValidation).
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const words = (page: Page) => page.getByRole('textbox', { name: /^Text on the image/ });
const checklist = (page: Page) => page.getByRole('region', { name: /^Checks for version/ });
const generate = (page: Page) => page.getByRole('button', { name: /^Generate (image|again)$/ });
const savedAt = (page: Page, version: number) => expect(page.getByRole('status').filter({ hasText: `Saved · version ${version}` })).toBeVisible({ timeout: 10_000 });

async function newDraft(page: Page) {
  await signInAt(page, '/marketing/create', 'creator');
  await page.getByRole('textbox', { name: /^Brief/ }).fill('Placeholder brief: a calm waiting area with plants and natural light, wide shot, for a feed post.');
  await page.getByRole('button', { name: 'Create draft' }).click();
  await expect(page).toHaveURL(/\/marketing\/create\/[^/]+$/, { timeout: 15_000 });
}

test('the question sits under the brief; With words opens one short line, saved as a new version', async ({ page }) => {
  await newDraft(page);
  await expect(page.getByRole('radio', { name: 'No text', exact: true })).toBeChecked();
  await expect(words(page)).toHaveCount(0);

  await page.getByRole('radio', { name: 'With words', exact: true }).check();
  await expect(words(page)).toBeFocused();
  // One line: a typed line break becomes a space.
  await words(page).fill('Join a research\nstudy near you');
  await expect(words(page)).toHaveValue('Join a research study near you');
  await expect(seen(page, '30 / 60')).toBeVisible();
  await savedAt(page, 2);
  await expect(seen(page, 'With words: “Join a research study near you”')).toBeVisible();
  await expect(checklist(page).getByText('Text on the image', { exact: true })).toBeVisible();

  // Too long: said at the field, and Validate waits.
  await words(page).fill('x'.repeat(61));
  await expect(seen(page, 'Shorten the text on the image to 60 characters.')).toBeVisible();
  await savedAt(page, 3);
  await expect(page.getByRole('button', { name: 'Validate version 3' })).toBeDisabled();

  // No text clears the words; that saves as a new version and the line leaves the checklist.
  await page.getByRole('radio', { name: 'No text', exact: true }).check();
  await expect(words(page)).toHaveCount(0);
  await savedAt(page, 4);
  await expect(checklist(page).getByText('Text on the image', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Validate version 4' })).toBeEnabled();
});

test('one Validate checks the words too; the results show what failed and why, and the box marks the words', async ({ page }) => {
  await newDraft(page);
  await page.getByRole('radio', { name: 'With words', exact: true }).check();
  await words(page).fill('A guaranteed cure, join now');
  await savedAt(page, 2);
  await expect(generate(page)).toBeDisabled();
  await expect(seen(page, "Validate the brief and the image text first. The caption isn't needed to generate.")).toBeVisible();

  await page.getByRole('button', { name: 'Validate version 2' }).click();
  await expect(page).toHaveURL(/\/checks\//);
  const cards = page.getByRole('group', { name: 'Checks of this version' });
  await expect(cards.getByText('Text on the image', { exact: true })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Text on the image: Failed' })).toHaveCount(1, { timeout: 15_000 });
  await cards.getByText('Text on the image', { exact: true }).click();
  await expect(seen(page, 'Checked text on the image')).toBeVisible();
  await expect(seen(page, 'Text on the image, version 2')).toBeVisible();
  await expect(seen(page, 'Suggested rewrite', { exact: true })).toBeVisible();
  await expect(seen(page, 'Your text on the image')).toBeVisible();

  await page.getByRole('link', { name: 'Back to the draft' }).click();
  await expect(checklist(page).getByText('Failed', { exact: true })).toBeVisible();
  await expect(seen(page, 'The text on the image failed validation. Fix and revalidate.').first()).toBeVisible();
  // The flagged words are underlined inside the words box, and each fix is used on its own.
  await expect(page.locator('[data-flag-layer] mark')).toHaveText(['guaranteed', 'cure']);
  // Fixed in place: a click on the marked word opens its pop-up.
  await page.locator('[data-flag-layer] mark').first().scrollIntoViewIfNeeded();
  const at = (await page.locator('[data-flag-layer] mark').first().boundingBox())!;
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  await page.getByRole('dialog', { name: 'Fix “guaranteed”' }).getByRole('button', { name: 'Use suggestion' }).click();
  await expect(words(page)).toHaveValue(/\[approved wording\]/);
  await expect(page.locator('[data-flag-layer] mark')).toHaveCount(1);
});

test('words that pass let the image be made with a model that writes words', async ({ page }) => {
  await newDraft(page);
  await page.getByRole('radio', { name: 'With words', exact: true }).check();
  await words(page).fill('Join a research study near you');
  await savedAt(page, 2);
  await page.getByRole('button', { name: 'Validate version 2' }).click();
  await expect(seen(page, 'Validation finished').first()).toBeAttached({ timeout: 15_000 });
  await page.getByRole('link', { name: 'Back to the draft' }).click();

  await expect(checklist(page).getByText('Text on the image', { exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: /Image model/ })).toContainText('Ideogram (simulation)');
  await expect(generate(page)).toBeEnabled({ timeout: 10_000 });
});
