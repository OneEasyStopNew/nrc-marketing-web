import { expect, test } from '@playwright/test';
import { lightTheme, signInAt } from './helpers';

/**
 * Dropdowns open below their field, with network logos (3 Dec 2026), and Schedule a post shows the
 * picked approved post with a thumbnail and a Preview.
 */

test.beforeEach(async ({ page }) => { await lightTheme(page); });

test('a dropdown opens below its field, also after a lower option was picked, and networks show their logos', async ({ page }, info) => {
  await signInAt(page, '/marketing/publications/planner', 'publisher');
  // On a phone the filters sit behind "Filters", and the list opens as a sheet.
  test.skip(info.project.name === 'mobile', 'Phones show dropdowns as a bottom sheet.');
  const field = page.getByRole('combobox', { name: 'Network' });
  const below = async () => {
    const list = page.getByRole('listbox');
    await expect(list).toBeVisible();
    const f = (await field.boundingBox())!;
    const l = (await list.boundingBox())!;
    expect(l.y).toBeGreaterThanOrEqual(f.y + f.height - 1);
  };
  await field.click();
  await below();
  await expect(page.getByRole('option', { name: 'Snapchat' }).locator('svg')).toHaveCount(1);
  await page.getByRole('option', { name: 'Snapchat' }).click();
  await field.click();
  await below();
});

test('Schedule a post shows the picked post with a thumbnail and a Preview of the whole post', async ({ page }) => {
  await signInAt(page, '/marketing/publications/planner', 'publisher');
  await page.getByRole('button', { name: 'Schedule a post' }).click();
  const dialog = page.getByRole('dialog', { name: 'Schedule a post' });
  await dialog.getByRole('combobox', { name: /Approved post/ }).click();
  await dialog.getByRole('combobox', { name: /Approved post/ }).fill('sim-cr-0003');
  await page.getByRole('option', { name: /^Placeholder brief: hands holding a clipboard.* · version 2$/ }).click();
  const chosen = dialog.getByLabel(/^Chosen post Placeholder brief: hands holding a clipboard.* · version 2$/);
  await expect(chosen.getByRole('img')).toBeVisible({ timeout: 10_000 });
  await expect(chosen.getByRole('button', { name: 'Preview the image' })).toHaveCount(0);
  await chosen.getByRole('button', { name: 'Preview' }).click();
  const preview = page.getByRole('dialog', { name: /^Preview: Placeholder brief: hands holding a clipboard.* · version 2$/ });
  await expect(preview).toBeVisible();
  await preview.getByRole('button', { name: 'Close preview' }).click();
  await expect(preview).toHaveCount(0);
  await expect(dialog).toBeVisible();
});
