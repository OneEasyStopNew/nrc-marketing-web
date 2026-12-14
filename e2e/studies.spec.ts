import { expect, test, type Page } from '@playwright/test';
import { lightTheme, navOf, openNav, seen, signInAt } from './helpers';

/**
 * Studies (GET /studies, /studies/{id}, /studies/{id}/snapshots) and "Use an uploaded image" on an
 * Instagram feed draft (POST /creatives/{id}/media), in simulation.
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

test('an admin sees each study, whether it takes drafts, its approved facts and their versions', async ({ page }) => {
  await signInAt(page, '/marketing/studies', 'admin');
  await expect(page.getByRole('heading', { level: 1, name: 'Studies' })).toBeVisible();
  const table = page.locator('[data-tour="studies-list"]');
  await expect(table.getByText('Study A (simulation)')).toBeVisible();
  await expect(table.getByText('Recruiting').first()).toBeVisible();
  await expect(table.getByText('Closed', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Open Study A (simulation)' }).click();
  await expect(page).toHaveURL(/[?&]study=/);
  const drawer = page.getByRole('dialog', { name: 'Study A (simulation)' });
  await expect(drawer.getByText('Approved facts')).toBeVisible();
  await expect(drawer.getByRole('heading', { name: 'Versions of the facts' })).toBeVisible();
  // Newest first: the latest version's row comes before version 1.
  const versions = drawer.locator('[data-tour="study-snapshots"] tbody tr');
  await expect(versions.first()).toContainText('3');
  await expect(versions.last()).toContainText('1');

  await drawer.getByRole('button', { name: 'Close' }).last().click();
  await expect(drawer).toHaveCount(0);
  await expect(page).not.toHaveURL(/[?&]study=/);
});

test('the studies list has a search, an availability filter, an order and a total, kept in the address', async ({ page }, info) => {
  // A phone folds the filters behind one "Filters" button: open it when the control is not on screen.
  const reveal = async (name: string) => {
    const control = page.getByRole('combobox', { name });
    if (info.project.name === 'mobile' && !(await control.isVisible())) await page.getByRole('button', { name: 'Filters', exact: true }).click();
    return control;
  };
  await signInAt(page, '/marketing/studies', 'admin');
  const table = page.locator('[data-tour="studies-list"]');
  await expect(seen(page, /^Showing 1–\d+ of \d+ studies$/)).toBeVisible();

  await page.getByRole('searchbox', { name: 'Search studies' }).fill('study a');
  await expect(seen(page, 'Showing 1–1 of 1 studies')).toBeVisible();
  await expect(table.getByText('Study A (simulation)')).toBeVisible();
  await expect(table.getByText('Study C (simulation)')).toHaveCount(0);
  await page.getByRole('searchbox', { name: 'Search studies' }).fill('');

  await (await reveal('Availability')).click();
  await page.getByRole('option', { name: 'Closed', exact: true }).click();
  await expect(page).toHaveURL(/[?&]availability=closed/);
  await expect(table.getByText('Study A (simulation)')).toHaveCount(0);
  await expect(table.getByText('Closed', { exact: true }).first()).toBeVisible();

  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page).not.toHaveURL(/availability=/);
  await expect(table.getByText('Study A (simulation)')).toBeVisible();

  await (await reveal('Order')).click();
  await page.getByRole('option', { name: 'Study, Z to A' }).click();
  await expect(page).toHaveURL(/[?&]order=title-desc/);
  await expect(table.locator('tbody tr').first()).not.toContainText('Study A (simulation)');
});

test('a closed study says it takes no new drafts', async ({ page }) => {
  await signInAt(page, '/marketing/studies', 'admin');
  await page.getByRole('button', { name: /^Open Study B/ }).click();
  await expect(seen(page, 'Takes no new drafts')).toBeVisible();
});

const uploadDialog = (page: Page) => page.getByRole('dialog', { name: 'Upload media' });

test('an Instagram feed draft can use an image uploaded for its study, without a new version', async ({ page }) => {
  const name = `sim-hallway-${Date.now()}.png`;
  await signInAt(page, '/marketing/media', 'creator');
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await expect(uploadDialog(page).locator('input[type=file]')).toHaveAttribute('accept', /image\/png/);
  await uploadDialog(page).locator('input[type=file]').setInputFiles({ name, mimeType: 'image/png', buffer: Buffer.from('placeholder png bytes') });
  await uploadDialog(page).getByRole('combobox', { name: /Study/ }).click();
  await page.getByRole('option', { name: /Study A/ }).click();
  await uploadDialog(page).getByRole('radio', { name: 'No', exact: true }).check();
  await uploadDialog(page).getByRole('button', { name: 'Upload', exact: true }).click();
  await expect(seen(page, 'Uploaded and checked')).toBeVisible({ timeout: 20_000 });

  // Through the side menu: a reload would sign the fixture user out and drop the upload.
  await openNav(page);
  await navOf(page).getByRole('link', { name: 'Create post' }).click();
  await expect(page).toHaveURL(/\/marketing\/create$/);
  await page.getByRole('combobox', { name: 'Post format' }).click();
  await page.getByRole('option', { name: /^Instagram · Feed image/ }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await page.getByRole('textbox', { name: /^Brief/ }).fill('A bright, empty clinic hallway for a recruitment post (simulation).');
  await expect(page.getByRole('textbox', { name: /^Brief/ })).toHaveValue(/clinic hallway/);
  await page.getByRole('button', { name: 'Create draft' }).click();
  await expect(page).toHaveURL(/\/marketing\/create\/sim-cr-[0-9a-f]{8}$/, { timeout: 15_000 });
  const status = page.getByRole('status').filter({ hasText: /Saved/ });
  await expect(status).toHaveText('Saved · version 1', { timeout: 15_000 });

  await page.getByRole('button', { name: 'Use an uploaded image' }).click();
  const picker = page.getByRole('dialog', { name: 'Use an uploaded image' });
  await picker.getByRole('radio', { name }).check();
  await picker.getByRole('button', { name: 'Use this image' }).click();
  await expect(picker).toHaveCount(0);
  await expect(seen(page, 'Uploaded image in use')).toBeVisible();
  await expect(status).toHaveText('Saved · version 1');
});

test('a Facebook draft does not offer an uploaded image', async ({ page }) => {
  await signInAt(page, '/marketing/create/sim-cr-0001', 'creator');
  await expect(page.getByRole('heading', { name: 'Image' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Use an uploaded image' })).toHaveCount(0);
});
