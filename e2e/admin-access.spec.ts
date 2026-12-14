import { expect, test } from '@playwright/test';
import { lightTheme, signInAt, simTools, navLink } from './helpers';

/**
 * NRC-58: only an admin may connect a Page or the ad account, so the admin role alone (as the
 * real API grants it) reaches Ads and Connected accounts. On Review post, an empty account list
 * says why instead of leaving an empty dropdown. Simulation mode.
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

test('the admin role alone sees and opens Connected accounts and Ads', async ({ page, isMobile }) => {
  await signInAt(page, '/marketing/integrations', 'admin-only');
  await expect(page.getByRole('heading', { level: 1, name: 'Connected accounts' })).toBeVisible();
  await expect(page.getByText('Not available with your role')).toHaveCount(0);

  if (!isMobile) {
    const menu = page.getByRole('navigation', { name: 'Main' });
    await expect(await navLink(page, 'Connected accounts')).toBeVisible();
    await expect(menu.getByRole('link', { name: 'Ads' })).toBeVisible();
    await expect(menu.getByRole('button', { name: 'Publishing', exact: true })).toHaveCount(0);
  }

  // A reload ends the simulation session, so sign in again at the Ads address.
  await signInAt(page, '/marketing/ads', 'admin-only');
  await expect(page.getByRole('heading', { level: 1, name: 'Ads' })).toBeVisible();
  await expect(page.getByText('Not available with your role')).toHaveCount(0);
});

test('an empty account list on Review post says why and links an admin to Connected accounts', async ({ page }) => {
  await simTools(page);
  await signInAt(page, '/marketing/approvals/post/sim-cr-0001', 'admin');
  await expect(page.getByRole('heading', { level: 1, name: 'Review post' })).toBeVisible();
  const where = page.getByRole('region', { name: 'Where it goes' });
  await expect(where.getByText(/No social account is connected yet/)).toHaveCount(0);

  await page.getByRole('button', { name: 'List no connected accounts' }).click();
  await expect(where.getByText('No social account is connected yet. Connect a Facebook Page or Instagram account first, then choose it here.')).toBeVisible();
  await where.getByRole('link', { name: 'Open Connected accounts' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Connected accounts' })).toBeVisible();
});
