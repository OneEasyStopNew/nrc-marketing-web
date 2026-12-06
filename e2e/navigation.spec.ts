import { expect, test } from '@playwright/test';
import { lightTheme, signInAt } from './helpers';

/**
 * A page change shows the new page as soon as the address changes (React Router
 * renders without React.startTransition; main.tsx, useTransitions={false}). With
 * transitions the old page stayed on screen after the address moved, and text
 * typed into it was lost when the new page replaced it. A slowed-down processor
 * makes that gap wide enough to catch every time.
 */

test.beforeEach(async ({ page }) => {
  await lightTheme(page);
});

test('on a slow computer, text typed as soon as the draft address shows stays in the draft', async ({ page }) => {
  await signInAt(page, '/marketing/create', 'creator');
  await page.getByRole('textbox', { name: /^Brief/ }).fill('Placeholder brief for a navigation test, long enough to be assessed by the placeholder rules.');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });

  await page.getByRole('button', { name: 'Create draft' }).click();
  await expect(page).toHaveURL(/\/marketing\/create\/[^/]+$/, { timeout: 30_000 });
  await page.getByRole('textbox', { name: /^Caption/ }).fill('Placeholder caption typed right after the move.');

  await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).getByText('Draft', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('textbox', { name: /^Caption/ })).toHaveValue('Placeholder caption typed right after the move.');
});
