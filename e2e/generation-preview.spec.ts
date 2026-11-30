import { expect, test, type Page } from '@playwright/test';
import { lightTheme, seen, signInAt } from './helpers';

/**
 * The post preview while an image is generated, in simulation mode: a
 * spinning circle sits on the picture area from the click on Generate until
 * the job ends. The seeded draft sim-cr-0001 is at version 3 with a current
 * PASS result (local src/mocks/data.ts).
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const SEEDED = '/marketing/create/sim-cr-0001';
const generate = (page: Page) => page.getByRole('button', { name: /^Generate (image|a new image)$/ });
const spinner = (page: Page) => page.getByRole('progressbar', { name: /^Generating (the|a new) image$/ });

test('the preview shows a spinning circle while the image is generated, then the image', async ({ page }) => {
  await signInAt(page, SEEDED, 'creator');
  await expect(seen(page, 'Allowed', { exact: true })).toBeVisible();
  await expect(spinner(page)).toHaveCount(0);

  await page.getByRole('radio', { name: 'No', exact: true }).check();
  await generate(page).click();
  await expect(spinner(page)).toBeVisible();

  await expect(seen(page, 'Image ready')).toBeVisible({ timeout: 15_000 });
  await expect(spinner(page)).toHaveCount(0);
  await expect(page.getByRole('img', { name: /^Generated image for the brief: .+ \(placeholder picture\)$/ })).toBeVisible();
});

test('the circle goes away when the generation is stopped', async ({ page }) => {
  await signInAt(page, SEEDED, 'creator');
  await expect(seen(page, 'Allowed', { exact: true })).toBeVisible();
  await page.getByRole('radio', { name: 'No', exact: true }).check();
  await generate(page).click();
  await expect(spinner(page)).toBeVisible();

  await page.getByRole('button', { name: 'Stop generating' }).click();
  await page.getByRole('button', { name: 'Stop generating' }).last().click();
  await expect(seen(page, 'Stopped', { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(spinner(page)).toHaveCount(0);
});
