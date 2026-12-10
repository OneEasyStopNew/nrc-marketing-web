import { expect, test, type Page } from '@playwright/test';
import { tourStepsFor, type Role } from '../src/config/help';
import { IN_DEVELOPMENT_IN_SIM as IN_DEVELOPMENT, lightTheme, settle, signInAt } from './helpers';

/**
 * The Guide button in the top bar walks the person through the page they are
 * on, one item at a time, with the steps for their roles (config/help).
 */

test.beforeEach(async ({ page }) => { await lightTheme(page); });
// No slide between steps, so the lit box is measured where it ends up.
test.use({ reducedMotion: 'reduce' });

const card = (page: Page) => page.getByRole('dialog');

test('the Guide button walks an administrator through Connected accounts, and Done or Esc ends it', async ({ page }) => {
  test.skip(IN_DEVELOPMENT.accounts, 'connected accounts are in development (config/inDevelopment.ts)');
  await signInAt(page, '/marketing/integrations', 'admin');
  await page.getByRole('button', { name: 'Guide' }).click();

  await expect(card(page).getByRole('heading', { name: 'Connect an account' })).toBeVisible();
  await expect(card(page).getByText('1 of 8', { exact: true })).toBeVisible();
  await expect(card(page).getByRole('button', { name: 'Back' })).toHaveCount(0);
  // The main button has the focus, so the keyboard can move through the tour.
  await expect(card(page).getByRole('button', { name: 'Next' })).toBeFocused();

  await card(page).getByRole('button', { name: 'Next' }).click();
  await expect(card(page).getByRole('heading', { name: 'One card per account' })).toBeVisible();
  await card(page).getByRole('button', { name: 'Back' }).click();
  await expect(card(page).getByText('1 of 8', { exact: true })).toBeVisible();

  for (let i = 0; i < 7; i += 1) await card(page).getByRole('button', { name: 'Next' }).click();
  await expect(card(page).getByRole('heading', { name: 'Take this tour again' })).toBeVisible();
  await card(page).getByRole('button', { name: 'Done' }).click();
  await expect(card(page)).toHaveCount(0);
  await expect(page.locator('[data-tour-layer]')).toHaveCount(0);

  await page.getByRole('button', { name: 'Guide' }).click();
  await expect(card(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
});

test('a page without a tour has the Guide button greyed out', async ({ page }) => {
  await signInAt(page, '/marketing/no-such-page', 'admin');
  await expect(page.getByRole('button', { name: 'Guide' })).toBeDisabled();
});

/** The simulation identities, their roles, and the pages their menu shows. */
const PEOPLE: { id: string; roles: Role[]; pages: string[]; org?: string }[] = [
  // Dashboards need analytics:read, which a creator and a policy approver do not have (as in the API).
  { id: 'creator', roles: ['creator'], pages: ['/marketing', '/marketing/create', '/marketing/validation', '/marketing/media', '/marketing/rules', '/marketing/usage'] },
  // The reviewer belongs to two organisations and picks one after sign-in.
  { id: 'reviewer', roles: ['reviewer'], org: 'NRC (simulation)', pages: ['/marketing', '/marketing/validation', '/marketing/media', '/marketing/rules', '/marketing/approvals', '/marketing/insights', '/marketing/usage'] },
  { id: 'publisher', roles: ['publisher'], pages: ['/marketing', '/marketing/validation', '/marketing/media', '/marketing/rules', '/marketing/publications', '/marketing/publications/planner', '/marketing/integrations', '/marketing/insights', '/marketing/usage'] },
  { id: 'policy-admin', roles: ['policy_admin'], pages: ['/marketing', '/marketing/validation', '/marketing/media', '/marketing/rules', '/marketing/insights', '/marketing/usage'] },
  { id: 'policy-approver', roles: ['policy_approver'], pages: ['/marketing', '/marketing/validation', '/marketing/media', '/marketing/rules', '/marketing/usage'] },
  { id: 'admin', roles: ['creator', 'reviewer', 'policy_admin', 'publisher', 'admin'], pages: ['/marketing', '/marketing/create', '/marketing/validation', '/marketing/media', '/marketing/rules', '/marketing/approvals', '/marketing/publications', '/marketing/publications/planner', '/marketing/integrations', '/marketing/insights', '/marketing/usage', '/marketing/team'] },
];

const overlap = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

for (const person of PEOPLE) {
  for (const path of person.pages) {
    test(`${person.id} on ${path}: every tour step lights its item and the card stays clear of it`, async ({ page }) => {
      const expected = tourStepsFor(path, person.roles);
      expect(expected.length, 'the page has a tour').toBeGreaterThan(1);
      await signInAt(page, path, person.id);
      if (person.org) { await page.locator('li button', { hasText: person.org }).click(); await settle(page); }
      await page.getByRole('button', { name: 'Guide' }).click();

      const shown: string[] = [];
      for (let left = expected.length; left > 0; left -= 1) {
        const title = await card(page).getByRole('heading', { level: 2 }).innerText();
        shown.push(title);
        const spot = await page.locator('[data-tour-spotlight]').boundingBox();
        const box = await page.locator('[data-tour-card]').boundingBox();
        expect(spot && box, `"${title}" is drawn`).toBeTruthy();
        expect(overlap(spot!, box!), `the card covers the lit item on "${title}"`).toBe(false);
        const done = card(page).getByRole('button', { name: 'Done' });
        if (await done.count()) { await done.click(); break; }
        await card(page).getByRole('button', { name: 'Next' }).click();
      }
      await expect(card(page)).toHaveCount(0);

      // Steps for things that are always there must all be shown, in order: a missing one is a missing data-tour mark.
      const required = expected.filter((s) => !s.optional).map((s) => s.title);
      expect(shown.filter((t) => required.includes(t))).toEqual(required);
    });
  }
}
