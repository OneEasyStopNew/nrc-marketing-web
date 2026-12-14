import { expect, test } from '@playwright/test';
import { lightTheme, signInAt, simTools } from './helpers';

/**
 * 9 Dec 2026 (Prabhu's go-live plan, Firoz's spec): the areas an image check points to are drawn
 * as numbered boxes over the checked image on the results page, solid for an area read by OCR and
 * dashed for a vision model's estimate, and listed under the image with the same numbers. The
 * simulation switch makes the next image check return two visibly fake areas.
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

test('the image results draw a numbered box for each area a finding points to', async ({ page }) => {
  await simTools(page);
  await signInAt(page, '/marketing/create/sim-cr-0001', 'creator');
  await page.getByRole('button', { name: 'Make the next image check mark areas on the image' }).click();
  await page.getByRole('button', { name: /^Validate version \d+$/ }).click();
  await expect(page).toHaveURL(/\/marketing\/validation\/sim-cr-0001\/checks\/[^/]+\/sim-run-/);
  await page.getByRole('group', { name: 'Checks of this version' }).getByText('Image', { exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Checked image' })).toBeVisible();

  const picture = page.getByRole('img', { name: /^The visual that was checked.*, with 2 marked areas listed below$/ });
  await expect(picture).toBeVisible({ timeout: 15_000 });
  await expect(picture.locator('[data-region]')).toHaveCount(2);
  await expect(picture.locator('[data-region="1"] rect[data-part="box"]')).not.toHaveAttribute('stroke-dasharray', /.+/);
  await expect(picture.locator('[data-region="2"] rect[data-part="box"]')).toHaveAttribute('stroke-dasharray', /.+/);

  const areas = page.getByRole('list', { name: 'Marked areas' });
  await expect(areas.getByRole('listitem').nth(0)).toContainText('Box 1 · SIM-IMG-1 points to this area: Near the top');
  await expect(areas.getByRole('listitem').nth(1)).toContainText('Box 2 · SIM-IMG-1 points to this approximate area (estimated by the model)');
});
