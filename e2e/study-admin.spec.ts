import { expect, test, type Page } from '@playwright/test';
import { lightTheme, navOf, openNav, seen, signInAt } from './helpers';

/**
 * Adding, editing and importing studies (NRC-73) on API PR #94, in simulation: admins only.
 * The simulation keeps its data in the page, so "a creator picks the new study" is checked on the
 * admin's own Create post, which reads the same context.studies a creator's does.
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

/** A note in the corner sits under the open drawer and cannot be clicked: wait for it to leave. */
const toastsGone = (page: Page) => expect(page.getByRole('region', { name: 'Notifications' }).getByRole('button', { name: 'Close' })).toHaveCount(0, { timeout: 20_000 });

const form = (page: Page) => page.getByRole('dialog', { name: /^(Add study|Edit )/ });
const box = (page: Page, name: string) => form(page).getByRole('textbox', { name: new RegExp(`^${name}`) });

async function fillStudy(page: Page, title: string) {
  await box(page, 'Title').fill(title);
  await box(page, 'Condition').fill('Placeholder condition (simulation)');
  await box(page, 'Eligibility summary').fill('Placeholder eligibility (simulation).');
  await box(page, 'Sites').fill('sim-site-north\nsim-site-south');
  await box(page, 'Claim 1').fill('Placeholder approved claim (simulation).');
  await box(page, 'Approved by').fill('approver@example.test');
}

test('an admin adds a study, and it is offered on Create post', async ({ page }) => {
  const title = `Study Z ${Date.now()} (simulation)`;
  await signInAt(page, '/marketing/studies', 'admin');
  await page.getByRole('button', { name: 'Add study' }).click();
  await expect(form(page)).toBeVisible();

  // Nothing filled: each field to fix is named, and nothing is sent.
  await form(page).getByRole('button', { name: 'Add study' }).click();
  await expect(form(page).getByText(/^Fix \d+ fields$/)).toBeVisible();
  await expect(form(page).getByText('Enter the study title.').first()).toBeVisible();

  await fillStudy(page, title);
  await form(page).getByRole('button', { name: 'Add disclosure' }).click();
  await box(page, 'Disclosure 1').fill('Placeholder disclosure (simulation).');
  await form(page).getByRole('button', { name: 'Add study' }).click();
  await expect(form(page)).toHaveCount(0);
  await expect(seen(page, `${title} added as version 1. Creators can pick it on Create post.`)).toBeVisible();
  // The new study opens on its version 1.
  const drawer = page.getByRole('dialog', { name: title });
  await expect(drawer.getByText('Version 1').first()).toBeVisible();
  await toastsGone(page);
  await drawer.getByRole('button', { name: 'Close' }).last().click();

  await openNav(page);
  // Create post is a button with a menu of the two ways to start.
  await navOf(page).getByRole('button', { name: 'Create post' }).click();
  await page.getByRole('menuitem', { name: /^Create with AI/ }).click();
  await page.getByRole('combobox', { name: 'Study Required' }).click();
  await expect(page.getByRole('option', { name: title })).toBeVisible();
});

test('editing saves version 2, says drafts keep their version, and an unchanged save adds none', async ({ page }) => {
  await signInAt(page, '/marketing/studies', 'admin');
  await page.getByRole('row').filter({ hasText: 'Study C (simulation)' }).first().click();
  await page.getByRole('dialog', { name: 'Study C (simulation)' }).getByRole('button', { name: 'Edit' }).click();
  await expect(form(page).getByText('Saving makes version 2')).toBeVisible();
  await expect(form(page).getByText(/Drafts already made keep the version they were made with/)).toBeVisible();

  await box(page, 'Approved by').fill('approver@example.test');
  await box(page, 'Claim 1').fill('A changed placeholder claim (simulation).');
  await form(page).getByRole('button', { name: 'Save as version 2' }).click();
  await expect(seen(page, /saved as version 2\. Drafts already made keep the version they were made with\./)).toBeVisible();
  const drawer = page.getByRole('dialog', { name: 'Study C (simulation)' });
  const versions = drawer.locator('[data-tour="study-snapshots"] tbody tr');
  await expect(versions).toHaveCount(2);
  await expect(versions.first()).toContainText('2');

  // The notes sit in the corner, under the open drawer: they need no closing here.
  await drawer.getByRole('button', { name: 'Edit' }).click();
  await box(page, 'Approved by').fill('approver@example.test');
  await form(page).getByRole('button', { name: 'Save as version 3' }).click();
  await expect(seen(page, 'Nothing changed: these are the facts of version 2, so no new version was saved.')).toBeVisible();

  // The list says who last changed each study: the viewer's own save reads their own name; a study nobody
  // changed in the app reads "Imported".
  await drawer.getByRole('button', { name: 'Close' }).last().click();
  const list = page.locator('[data-tour="studies-list"]');
  await expect(list.locator('tbody tr', { hasText: 'Study C (simulation)' })).toContainText('Sim Administrator');
  await expect(list.locator('tbody tr', { hasText: 'Study A (simulation)' })).toContainText('Imported');
});

const HEADER = 'external_ref,title,recruitment_status,condition,eligibility_summary,sites,approved_claims';
const csv = (rows: string[]) => Buffer.from([HEADER, ...rows].join('\n'));

async function chooseFile(page: Page, rows: string[], name = 'sim-studies.csv') {
  const drawer = page.getByRole('dialog', { name: 'Import studies from CSV' });
  await drawer.locator('input[type=file]').setInputFiles({ name, mimeType: 'text/csv', buffer: csv(rows) });
  await drawer.getByRole('textbox', { name: /^Approved by/ }).fill('approver@example.test');
  return drawer;
}

test('an import is checked row by row, refused whole when a row is refused, then saved on Confirm', async ({ page }) => {
  const stamp = Date.now();
  await signInAt(page, '/marketing/studies', 'admin');
  await page.getByRole('button', { name: 'Import CSV' }).click();

  const good = `sim-imp-${stamp}-1,Study Imp ${stamp} (simulation),recruiting,Placeholder condition,Placeholder eligibility,sim-site-1,claim-1: Placeholder claim`;
  let drawer = await chooseFile(page, [good, `sim-imp-${stamp}-2,Study Bad (simulation),recruiting,,Placeholder eligibility,sim-site-1,`]);
  await drawer.getByRole('button', { name: 'Check file' }).click();
  await expect(seen(page, '1 row is refused')).toBeVisible();
  await expect(drawer.getByText(/Nothing will be saved/)).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Confirm and save' })).toBeDisabled();

  drawer = await chooseFile(page, [good], 'sim-studies-fixed.csv');
  await drawer.getByRole('button', { name: 'Check file' }).click();
  await expect(seen(page, 'Ready to save', { exact: true })).toBeVisible();
  await expect(drawer.getByRole('cell', { name: /New study/ })).toBeVisible();
  await drawer.getByRole('button', { name: 'Confirm and save' }).click();
  await expect(seen(page, 'Saved', { exact: true })).toBeVisible();
  await drawer.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('[data-tour="studies-list"]').getByText(`Study Imp ${stamp} (simulation)`)).toBeVisible();
});

test('a file with patient columns is refused before any row is read', async ({ page }) => {
  await signInAt(page, '/marketing/studies', 'admin');
  await page.getByRole('button', { name: 'Import CSV' }).click();
  const drawer = page.getByRole('dialog', { name: 'Import studies from CSV' });
  await drawer.locator('input[type=file]').setInputFiles({ name: 'sim-bad.csv', mimeType: 'text/csv', buffer: Buffer.from(`${HEADER},patient_name\n`) });
  await drawer.getByRole('textbox', { name: /^Approved by/ }).fill('approver@example.test');
  await drawer.getByRole('button', { name: 'Check file' }).click();
  await expect(seen(page, 'The file was not read')).toBeVisible();
  await expect(seen(page, /Looks like patient data, remove: patient_name/)).toBeVisible();
});

test('a creator does not see Studies, and its address says they have no permission', async ({ page }) => {
  await signInAt(page, '/marketing/create', 'creator');
  await openNav(page);
  await expect(navOf(page).getByRole('button', { name: 'Create post' })).toBeVisible();
  await expect(navOf(page).getByRole('link', { name: 'Studies' })).toHaveCount(0);
  await signInAt(page, '/marketing/studies', 'creator');
  await expect(seen(page, 'Not available with your role')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add study' })).toHaveCount(0);
});
