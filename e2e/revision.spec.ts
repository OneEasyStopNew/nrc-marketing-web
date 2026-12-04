import { expect, test, type Page } from '@playwright/test';
import { lightTheme, seen, signInAt } from './helpers';

/**
 * NRC-22 demo slice in simulation mode: manual revision, version timeline and
 * compare, restoring an older text as a new version, findings to fix beside
 * the editor, and revalidation. (412 recovery is covered in create.spec.ts.)
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const SEEDED = '/marketing/create/sim-cr-0001';
const SEEDED_BRIEF = 'Placeholder brief: a calm, bright clinic waiting room with no people, for a recruitment post.';
const brief = (page: Page) => page.getByRole('textbox', { name: /^Brief/ });
const saveStatus = (page: Page) => page.getByRole('status').filter({ hasText: /Saved|Saving|Unsaved|Not saved|failed|conflict|Read-only/ });
const versions = (page: Page) => page.getByRole('list', { name: 'Saved versions, newest first' }).getByRole('listitem');
/** The Versions card starts folded to the latest version; this opens it. */
async function openVersions(page: Page) {
  const bar = page.getByRole('button', { name: /^Versions\b/ });
  await expect(bar).toContainText(/Latest: Version \d+/, { timeout: 15_000 });
  if ((await bar.getAttribute('aria-expanded')) !== 'true') await bar.click();
}

test('each save adds a version; an older text can be compared and used again without changing history', async ({ page }) => {
  await signInAt(page, SEEDED, 'creator');
  await openVersions(page);
  await expect(versions(page)).toHaveCount(1);
  await expect(versions(page).first()).toContainText('Version 3');
  await expect(versions(page).first()).toContainText('Passed');

  await brief(page).fill('A possible new option for adults, explained by the study team.');
  await expect(saveStatus(page)).toHaveText('Saved · version 4', { timeout: 10_000 });
  await expect(versions(page)).toHaveCount(2);
  await expect(versions(page).first()).toContainText('Version 4');
  await expect(versions(page).first()).toContainText('Current');
  await expect(versions(page).first()).toContainText('Not validated');
  await expect(versions(page).nth(1)).toContainText('Passed (old)');

  await page.getByRole('button', { name: 'Compare version 3 with the text now' }).click();
  const dialog = page.getByRole('dialog', { name: 'Version 3 compared with the text now' });
  await expect(dialog).toBeVisible();
  const briefDiff = dialog.getByRole('region', { name: 'Brief differences' });
  await expect(briefDiff.locator('del').first()).toContainText('Placeholder');
  await expect(briefDiff.locator('ins', { hasText: 'possible' })).toHaveCount(1);
  await expect(dialog.getByRole('region', { name: 'Caption differences' })).toContainText('No change');

  await dialog.getByRole('button', { name: 'Use version 3 text' }).click();
  await expect(dialog).toBeHidden();
  await expect(brief(page)).toHaveValue(SEEDED_BRIEF);
  await expect(brief(page)).toBeFocused();
  await expect(saveStatus(page)).toHaveText('Saved · version 5', { timeout: 10_000 });
  await expect(versions(page)).toHaveCount(3);
  await expect(versions(page).nth(1)).toContainText('Version 4');
});

test('findings are marked in the brief itself, and a fixed brief revalidates as a new version', async ({ page }) => {
  await signInAt(page, SEEDED, 'creator');
  await brief(page).fill('A guaranteed result for everyone who joins this research study.');
  await expect(saveStatus(page)).toHaveText('Saved · version 4', { timeout: 10_000 });
  await page.getByRole('button', { name: 'Validate version 4' }).click();
  await expect(seen(page, 'Finished', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(seen(page, 'Failed', { exact: true }).first()).toBeVisible();

  // "Fix in place A" (3 Dec 2026): a finding that points at words is marked in the box, not listed.
  await page.getByRole('link', { name: 'Back to the draft' }).click();
  const mark = page.locator('[data-flag-layer] mark', { hasText: 'guaranteed' });
  await expect(mark).toHaveCount(1);
  await expect(seen(page, '1 to fix', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Findings to fix' })).toHaveCount(0);
  // A click on the marked word opens its pop-up: "Use suggestion", and "Why?" for the reason and the new words.
  const at = (await mark.boundingBox())!;
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  const popup = page.getByRole('dialog', { name: 'Fix “guaranteed”' });
  await expect(popup.getByRole('button', { name: 'Use suggestion' })).toBeVisible();
  await popup.getByRole('button', { name: 'Why?' }).click();
  await expect(popup).toContainText('Claims a benefit');
  await expect(popup).toContainText('Changes it to');
  await page.keyboard.press('Escape');

  // Rewriting the words takes their mark away.
  await brief(page).fill('An optional research study for adults, explained by the study team.');
  await expect(mark).toHaveCount(0);
  await expect(saveStatus(page)).toHaveText('Saved · version 5', { timeout: 10_000 });
  await expect(seen(page, 'Out of date').first()).toBeVisible();

  await page.getByRole('button', { name: 'Validate version 5' }).click();
  await expect(seen(page, 'Passed the assessed checks').first()).toBeVisible({ timeout: 15_000 });
  await page.getByRole('link', { name: 'Back to the draft' }).click();
  await expect(page.getByRole('region', { name: 'Findings to fix' })).toHaveCount(0);
  await openVersions(page);
  await expect(versions(page).first()).toContainText('Passed');
  await expect(versions(page).nth(1)).toContainText('Failed');
});

test('a closed study draft can be compared but not changed', async ({ page }) => {
  await signInAt(page, '/marketing/create/sim-cr-0002', 'creator-closed');
  await openVersions(page);
  await page.getByRole('button', { name: 'Compare version 2 with the text now' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('No change');
  await expect(dialog.getByRole('button', { name: /^Use version/ })).toHaveCount(0);
});

test('the Versions card is folded to the latest version, and its filter box can search, pick a day or turn the order', async ({ page }) => {
  await signInAt(page, SEEDED, 'creator');
  await expect(page.getByRole('button', { name: /^Versions\b/ })).toContainText('Latest: Version 3', { timeout: 15_000 });
  await expect(versions(page)).toHaveCount(0);
  await brief(page).fill('A possible new option for adults, explained by the study team.');
  await expect(saveStatus(page)).toHaveText('Saved · version 4', { timeout: 10_000 });
  await openVersions(page);
  await expect(versions(page)).toHaveCount(2);

  await page.getByRole('searchbox', { name: 'Search versions' }).fill('version 3');
  await expect(versions(page)).toHaveCount(1);
  await expect(versions(page).first()).toContainText('Version 3');

  // Date saved: the box becomes a date field; version 4 was saved today.
  await page.getByRole('combobox', { name: 'Filter by' }).click();
  await page.getByRole('option', { name: 'Date saved' }).click();
  await expect(page.getByRole('searchbox', { name: 'Search versions' })).toHaveCount(0);
  const today = new Date();
  await page.getByRole('group', { name: 'Day saved' }).or(page.getByLabel('Day saved')).first().click();
  // Today's exact cell, in this month's own grid: a phone shows several months at once, and the month
  // before also shows the first days of this one, so a day number or even the full date appears twice.
  const todayName = today.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const month = today.toLocaleDateString('en-US', { month: 'long' });
  await page.getByRole('grid', { name: new RegExp(`^${month}\\b`) }).getByRole('gridcell', { name: todayName, exact: true }).click();
  await expect(versions(page).first()).toContainText('Version 4');
  // On a phone the calendar (Astryx DatePicker) stays open after a pick and covers the filter row; close it as a person would.
  const calendar = page.getByRole('dialog', { name: 'Choose date' });
  if (await calendar.isVisible()) await page.keyboard.press('Escape');
  await expect(calendar).toBeHidden();

  // Order: oldest first.
  await page.getByRole('combobox', { name: 'Filter by' }).click();
  await page.getByRole('option', { name: 'Order' }).click();
  await page.getByRole('combobox', { name: 'Order' }).click();
  await page.getByRole('option', { name: 'Oldest first' }).click();
  await expect(page.getByRole('list', { name: 'Saved versions, oldest first' }).getByRole('listitem').first()).toContainText(/Version [123](?!\d)/);
});
