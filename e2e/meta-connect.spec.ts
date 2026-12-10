import { expect, test } from '@playwright/test';
import { connectWith, lightTheme, seen, signInAgain, signInAt } from './helpers';

/**
 * Connecting Facebook Pages and Instagram accounts (NRC-13), in simulation. "Connect an account", then
 * "Facebook Page or Instagram account", sends the browser to a pretend Meta login that returns straight to this page with the outcome
 * in the address. Simulation tokens live in memory, so the Sign in page comes back first, as it
 * does for a real reload. Nothing is connected until the person picks accounts.
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const PAGE = '/marketing/integrations';

test('an administrator connects a Page: log in, pick one account, and it appears in the list', async ({ page }) => {
  await signInAt(page, PAGE, 'admin');
  await expect(page.getByRole('heading', { level: 1, name: 'Connected accounts' })).toBeVisible();
  await expect(page.getByLabel('Sim Page A, Facebook')).toHaveCount(0);

  await connectWith(page, 'Facebook Page or Instagram account');
  await signInAgain(page, 'admin');

  // Back from Meta: the address is cleaned, and the accounts Meta listed are offered, none chosen.
  const dialog = page.getByRole('dialog', { name: 'Choose the accounts to connect' });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/marketing\/integrations$/);
  await expect(dialog.getByRole('button', { name: 'Connect 0 accounts' })).toHaveAttribute('aria-disabled', 'true');
  await expect(dialog.getByRole('checkbox', { name: 'Instagram: Sim Instagram A' })).not.toBeChecked();
  await expect(dialog.getByText('Cannot publish yet: Meta did not grant page_task:CREATE_CONTENT', { exact: false })).toBeVisible();

  await dialog.getByRole('checkbox', { name: 'Facebook: Sim Page A' }).check();
  await dialog.getByRole('button', { name: 'Connect 1 account' }).click();

  await expect(seen(page, '1 account connected')).toBeVisible();
  const card = page.getByLabel('Sim Page A, Facebook');
  await expect(card).toBeVisible();
  await expect(card.getByText('Test only', { exact: true })).toBeVisible();
  // Only what was picked is connected.
  await expect(page.getByLabel('Sim Instagram A, Instagram')).toHaveCount(0);
  await expect(page.getByLabel('Sim Page B, Facebook')).toHaveCount(0);

  // The picker is closed once the accounts are bound.
  await expect(dialog).toHaveCount(0);
});

test('a cancelled Meta login says what happened and what to do', async ({ page }) => {
  await signInAt(page, `${PAGE}?meta_connection=sim-connection-failed&meta_connect=failed`, 'admin');
  await expect(seen(page, 'Meta login did not finish')).toBeVisible();
  await expect(seen(page, /The Meta login was cancelled, so nothing was connected\. Start again with Connect an account/)).toBeVisible();
  await expect(page).toHaveURL(/\/marketing\/integrations$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test("the backend's own landing for an invalid login link reaches the same page", async ({ page }) => {
  await signInAt(page, '/accounts?meta_connect=failed&reason=invalid_state', 'admin');
  await expect(page.getByRole('heading', { level: 1, name: 'Connected accounts' })).toBeVisible();
  await expect(seen(page, /The Meta login link was not valid or was already used\. Nothing was connected/)).toBeVisible();
  await expect(page).toHaveURL(/\/marketing\/integrations$/);
});

test('disconnecting asks first, then keeps the account listed as Disconnected', async ({ page }) => {
  await signInAt(page, PAGE, 'admin');
  const name = /^Disconnect NRC Community/;
  await page.getByRole('button', { name }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm.getByText('Posts already live on Facebook are not removed', { exact: false })).toBeVisible();
  await confirm.getByRole('button', { name: 'Disconnect', exact: true }).click();
  await expect(seen(page, /NRC Community \(simulation page\) disconnected/)).toBeVisible();
  const card = page.getByLabel('NRC Community (simulation page), Facebook');
  await expect(card.getByText('Disconnected', { exact: true }).first()).toBeVisible();
  await expect(card.getByRole('button', { name: /^Disconnect / })).toHaveCount(0);
});

test('a publisher sees the accounts but cannot connect or change them', async ({ page }) => {
  await signInAt(page, PAGE, 'publisher');
  await expect(page.getByRole('heading', { level: 1, name: 'Connected accounts' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Connect an account' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Reconnect / })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^What .* can publish$/ }).first()).toBeVisible();
});
