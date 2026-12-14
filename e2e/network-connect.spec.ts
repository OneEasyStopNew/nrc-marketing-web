import { expect, test } from '@playwright/test';
import { connectWith, lightTheme, seen, signInAgain, signInAt } from './helpers';

/**
 * Connecting Threads, TikTok, LinkedIn, YouTube and X accounts (NRC-34 to NRC-37, NRC-71), in simulation.
 * "Connect an account" lists every network; each sends the browser to a pretend login that
 * returns straight to this page. Threads and TikTok ask to confirm the one account found;
 * LinkedIn offers Pages to tick; YouTube offers channels to pick one. Simulation tokens live in
 * memory, so the Sign in page comes back first, as it does for a real reload.
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const PAGE = '/marketing/integrations';

test('Threads: log in, confirm the profile shown, and it appears in the list', async ({ page }) => {
  await signInAt(page, PAGE, 'admin');
  await connectWith(page, 'Threads profile');
  await signInAgain(page, 'admin');
  const dialog = page.getByRole('dialog', { name: 'Connect this Threads profile?' });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/marketing\/integrations$/);
  await expect(dialog.getByText('Sim Threads A')).toBeVisible();
  await dialog.getByRole('button', { name: 'Connect this profile' }).click();
  await expect(seen(page, '1 account connected')).toBeVisible();
  await expect(page.getByLabel('Sim Threads A, Threads')).toBeVisible();
  await expect(dialog).toHaveCount(0);
});

test('X: confirm the account shown; it is listed as waiting for platform access (NRC-71)', async ({ page }) => {
  // Needs NETWORK_SIM.x in the local src/mocks/data.ts (git-ignored).
  await signInAt(page, PAGE, 'admin');
  await connectWith(page, 'X account');
  await signInAgain(page, 'admin');
  const dialog = page.getByRole('dialog', { name: 'Connect this X account?' });
  await expect(dialog.getByText('Sim X A')).toBeVisible();
  await expect(dialog.getByText(/@sim_x_a/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Connect this account' }).click();
  await expect(seen(page, '1 account connected')).toBeVisible();
  const card = page.getByLabel('Sim X A, X');
  await expect(card.getByText('Waiting for platform access', { exact: true })).toBeVisible();
  await expect(card.getByText('Cannot publish')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Check Sim X A with X' })).toBeVisible();
});

test('TikTok: the account found says how it can post before it is connected', async ({ page }) => {
  await signInAt(page, PAGE, 'admin');
  await connectWith(page, 'TikTok account');
  await signInAgain(page, 'admin');
  const dialog = page.getByRole('dialog', { name: 'Connect this TikTok account?' });
  await expect(dialog.getByText(/Only the creator can see the post/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Connect this account' }).click();
  await expect(seen(page, '1 account connected')).toBeVisible();
  await expect(page.getByLabel('Sim TikTok A, TikTok')).toBeVisible();
});

test('LinkedIn: only the Page ticked is connected; a Page the role cannot post to says why', async ({ page }) => {
  await signInAt(page, PAGE, 'admin');
  await connectWith(page, 'LinkedIn Page');
  await signInAgain(page, 'admin');
  const dialog = page.getByRole('dialog', { name: 'Choose the LinkedIn Pages to connect' });
  await expect(dialog.getByRole('button', { name: 'Connect 0 accounts' })).toHaveAttribute('aria-disabled', 'true');
  await expect(dialog.getByText(/Cannot publish yet: LinkedIn did not grant/)).toBeVisible();
  await dialog.getByRole('checkbox', { name: 'Page: Sim LinkedIn Page A' }).check();
  await dialog.getByRole('button', { name: 'Connect 1 account' }).click();
  await expect(seen(page, '1 account connected')).toBeVisible();
  await expect(page.getByLabel('Sim LinkedIn Page A, LinkedIn')).toBeVisible();
  await expect(page.getByLabel('Sim LinkedIn Page B, LinkedIn')).toHaveCount(0);
});

test('YouTube: pick one channel from the Google login', async ({ page }) => {
  await signInAt(page, PAGE, 'admin');
  await connectWith(page, 'YouTube channel');
  await signInAgain(page, 'admin');
  const dialog = page.getByRole('dialog', { name: 'Choose the YouTube channel to connect' });
  await expect(dialog.getByRole('button', { name: 'Connect this channel' })).toHaveAttribute('aria-disabled', 'true');
  await dialog.getByRole('radio', { name: /Sim YouTube Channel A/ }).check();
  await dialog.getByRole('button', { name: 'Connect this channel' }).click();
  await expect(seen(page, '1 account connected')).toBeVisible();
  await expect(page.getByLabel('Sim YouTube Channel A, YouTube')).toBeVisible();
});

test('a cancelled Google login says what happened and what to do', async ({ page }) => {
  await signInAt(page, `${PAGE}?youtube_connection=sim-network-connection-failed&youtube_connect=failed`, 'admin');
  await expect(seen(page, 'Google login did not finish')).toBeVisible();
  await expect(seen(page, /The Google login was cancelled, so nothing was connected\. Start again with Connect an account/)).toBeVisible();
  await expect(page).toHaveURL(/\/marketing\/integrations$/);
});

test('checking a TikTok account asks TikTok and shows what its post screen may offer', async ({ page }) => {
  await signInAt(page, PAGE, 'admin');
  const card = page.getByLabel('nrc_estudios_sim, TikTok');
  await card.getByRole('button', { name: 'Check nrc_estudios_sim with TikTok' }).click();
  await expect(seen(page, 'nrc_estudios_sim checked with TikTok')).toBeVisible();
  await expect(card.getByRole('heading', { name: 'TikTok post options' })).toBeVisible();
  await expect(card.getByText('Only the creator', { exact: true })).toBeVisible();
});

test('a LinkedIn account shows its author and which statistics it may read', async ({ page }) => {
  await signInAt(page, PAGE, 'admin');
  await page.getByRole('button', { name: 'What NRC Research (simulation company page) can publish' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'LinkedIn details' })).toBeVisible();
  await expect(dialog.getByText('LinkedIn API version')).toBeVisible();
});

test('disconnecting a YouTube channel names YouTube, and the channel stays listed', async ({ page }) => {
  await signInAt(page, PAGE, 'admin');
  await page.getByRole('button', { name: /^Disconnect NRC Research \(simulation channel\)/ }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm.getByText('Posts already live on YouTube are not removed', { exact: false })).toBeVisible();
  await confirm.getByRole('button', { name: 'Disconnect', exact: true }).click();
  await expect(seen(page, /NRC Research \(simulation channel\) disconnected/)).toBeVisible();
  await expect(page.getByLabel('NRC Research (simulation channel), YouTube').getByText('Disconnected', { exact: true }).first()).toBeVisible();
});

test('a publisher who cannot connect accounts can still read what each network supports', async ({ page }) => {
  await signInAt(page, PAGE, 'publisher');
  await page.getByRole('button', { name: 'What each network supports' }).click();
  const dialog = page.getByRole('dialog', { name: 'What each network supports' });
  await expect(dialog.getByRole('heading', { level: 3 }).first()).toBeVisible();
  // The networks' notes sit in tooltips since 14 Dec 2026; each network is a heading with its logo.
  await dialog.getByRole('button', { name: 'Close' }).first().click();
  await expect(dialog).toHaveCount(0);
});

test('each network says whether publishing works there, and X waits for approval (NRC-31)', async ({ page }) => {
  await signInAt(page, PAGE, 'publisher');
  await page.getByRole('button', { name: 'What each network supports' }).click();
  const dialog = page.getByRole('dialog', { name: 'What each network supports' });
  await expect(dialog.getByRole('heading', { level: 3, name: 'X' })).toBeVisible();
  await expect(dialog.getByText('Waiting for platform approval', { exact: true })).toBeVisible();
  await expect(dialog.getByText(/X developer access and the app's OAuth 2\.0 credentials are not set up yet/)).toBeVisible();
  await expect(dialog.getByText('Publishing works', { exact: true })).toHaveCount(2);
  await expect(dialog.getByText('Not built yet', { exact: true }).first()).toBeVisible();
});
