import { expect, test, type Page } from '@playwright/test';
import { lightTheme, seen, signInAt } from './helpers';

/**
 * Social sets and access groups (NRC-31, in API main), in simulation. An administrator makes
 * sets, puts connected accounts in them, makes access groups, adds people and gives each group
 * view or publish on some sets. Nobody else may open the screen.
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const PAGE = '/marketing/social-sets';
const unique = (base: string) => `${base} ${Math.random().toString(36).slice(2, 7)} (simulation)`;

async function choose(page: Page, box: string | RegExp, option?: RegExp) {
  await page.getByRole('dialog').getByRole('combobox', { name: box }).click();
  const options = page.getByRole('option');
  await (option ? options.filter({ hasText: option }) : options).first().click();
}

async function makeSet(page: Page, name: string) {
  await page.getByRole('button', { name: 'New social set' }).click();
  const dialog = page.getByRole('dialog', { name: 'New social set' });
  await dialog.getByRole('textbox', { name: /^Name/ }).fill(name);
  await dialog.getByRole('button', { name: 'Make the set' }).click();
  await expect(seen(page, `${name} made`)).toBeVisible();
}

test('an administrator sees the sets, makes one, and a name already used is refused in the form', async ({ page }) => {
  await signInAt(page, PAGE, 'admin');
  await expect(page.getByRole('heading', { level: 1, name: 'Social sets' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'NRC US (simulation)' }).first()).toBeVisible();
  const name = unique('Brand');
  await makeSet(page, name);
  await expect(page.getByRole('row').filter({ hasText: name }).first()).toBeVisible();
  await page.getByRole('button', { name: 'New social set' }).click();
  const dialog = page.getByRole('dialog', { name: 'New social set' });
  await dialog.getByRole('textbox', { name: /^Name/ }).fill(name.toUpperCase());
  await dialog.getByRole('button', { name: 'Make the set' }).click();
  await expect(dialog.getByText(/is already used\. Choose another name\./).first()).toBeVisible();
});

test('an account put in a new set says where it moved from, and can be taken out again', async ({ page }) => {
  await signInAt(page, PAGE, 'admin');
  const name = unique('Region');
  await makeSet(page, name);
  await page.getByRole('row').filter({ hasText: name }).first().click();
  const dialog = page.getByRole('dialog', { name });
  await expect(dialog.getByRole('heading', { name: 'No accounts in this set' })).toBeVisible();
  await choose(page, 'Add an account');
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(seen(page, /was moved here from|was added to this set/)).toBeVisible();
  const takeOut = dialog.getByRole('button', { name: /^Take .+ out of this set$/ });
  await expect(takeOut).toHaveCount(1);
  await takeOut.click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Take out' }).click();
  await expect(seen(page, /stays connected/)).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'No accounts in this set' })).toBeVisible();
});

test('an access group gets a person and publish on a set', async ({ page }) => {
  // Sign-in keeps only the page path, never the rest of the address, so the tab is picked after.
  await signInAt(page, PAGE, 'admin');
  await page.getByRole('tab', { name: 'Access groups' }).click();
  const name = unique('Team');
  await page.getByRole('button', { name: 'New access group' }).click();
  const create = page.getByRole('dialog', { name: 'New access group' });
  await create.getByRole('textbox', { name: /^Name/ }).fill(name);
  await create.getByRole('button', { name: 'Make the group' }).click();
  await page.getByRole('row').filter({ hasText: name }).first().click();
  const dialog = page.getByRole('dialog', { name });
  // A person is found by name and picked; the id goes to the API.
  const person = dialog.getByRole('combobox', { name: /^Add a person/ });
  await person.fill('Sim Pub');
  await page.getByRole('option', { name: 'Sim Publisher' }).click();
  await dialog.getByRole('button', { name: 'Add', exact: true }).first().click();
  await expect(dialog.getByRole('button', { name: 'Take Sim Publisher out of this group' })).toBeVisible();
  // A name nobody has finds nobody, so nothing can be added by mistake.
  await person.fill('nobody-here');
  await expect(page.getByText('Nobody matches.', { exact: false }).first()).toBeVisible();
  await choose(page, 'Give a set', /NRC US \(simulation\)/);
  await choose(page, 'Permission', /Can publish/);
  await dialog.getByRole('button', { name: 'Give', exact: true }).click();
  await expect(seen(page, /can publish on NRC US \(simulation\)/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Take NRC US (simulation) away from this group' })).toBeVisible();
});

test('a creator cannot open the screen by a direct link', async ({ page }) => {
  await signInAt(page, PAGE, 'creator');
  await expect(page.getByRole('heading', { name: 'Not available with your role' })).toBeVisible();
});

test('the limits show above the tabs, and History records a new set and can be narrowed to it', async ({ page }) => {
  await signInAt(page, PAGE, 'admin');
  await expect(page.getByText(/connected accounts/).first()).toBeVisible();
  const name = unique('History');
  await makeSet(page, name);
  await page.getByRole('tab', { name: 'History' }).click();
  await expect(page.getByText(`Social set ${name} made`).first()).toBeVisible();
  await page.getByRole('combobox', { name: 'Social set' }).click();
  await page.getByRole('option').filter({ hasText: name }).first().click();
  await expect(page.getByText(`Social set ${name} made`).first()).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: `Social set ${name} made` }).getByRole('cell', { name: 'Sim Administrator' })).toBeVisible();
});
