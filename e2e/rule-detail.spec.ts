import { expect, test, type Page } from '@playwright/test';
import { lightTheme, signInAt } from './helpers';

/**
 * Rule details on the Rules page, in simulation against GET /policy-bundles/{id}/rules.
 * The fake API builds the placeholder bundle from the local, git-ignored src/mocks/data.ts
 * (SIM-COMPLETE-1, SIM-FACTS-1, SIM-POLICY-4).
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const ruleCard = (page: Page, id: string) => page.getByLabel(`Rule ${id}`, { exact: true });

test('a creator opens a rule and sees how it is checked, the phrases it forbids and its source', async ({ page }) => {
  await signInAt(page, '/marketing/rules', 'creator');
  await ruleCard(page, 'SIM-FACTS-1').getByRole('button', { name: 'Details of SIM-FACTS-1' }).click();
  await expect(page).toHaveURL(/[?&]rule=SIM-FACTS-1/);

  const drawer = page.getByRole('dialog');
  await expect(drawer.getByText('SIM-FACTS-1 · rule version 2')).toBeVisible();
  await expect(drawer.getByText('The model decides, after a check for listed phrases.')).toBeVisible();
  await expect(drawer.getByRole('heading', { name: 'Phrases the post must not use' })).toBeVisible();
  await expect(drawer.getByText('“guaranteed”')).toBeVisible();
  await expect(drawer.getByText('Placeholder rules (simulation) · clause Sim 2.3 (simulation)')).toBeVisible();
  await expect(drawer.getByText('[Placeholder clause text for Sim 2.3 (simulation)]')).toBeVisible();

  await drawer.getByRole('button', { name: 'Close' }).last().click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).not.toHaveURL(/[?&]rule=/);
});

test('a rule that needs a person to decide says so', async ({ page }) => {
  await signInAt(page, '/marketing/rules', 'creator');
  await ruleCard(page, 'SIM-POLICY-4').getByRole('button', { name: 'Details of SIM-POLICY-4' }).click();
  await expect(page.getByRole('dialog').getByText('A person confirms it; the app records who and when.')).toBeVisible();
});
