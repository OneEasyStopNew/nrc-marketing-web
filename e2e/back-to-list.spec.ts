import { expect, test, type Page } from '@playwright/test';
import { IN_DEVELOPMENT_IN_SIM as IN_DEVELOPMENT, lightTheme, settle, signInAt } from './helpers';

/**
 * A list's tab and filters live in the web address (lib/urlState.ts), so the
 * browser's Back button, the breadcrumb and "Back to the queue" return to the
 * list exactly as the person left it, not to its default tab.
 *
 * Tokens live in memory, so page.goto() and page.reload() sign out, and
 * sign-in drops the query string on purpose (auth/returnTo.ts). The tests
 * therefore move inside the app with `visit`, the way a link does.
 */

test.beforeEach(async ({ page }) => { await lightTheme(page); });

const tab = (page: Page, name: RegExp) => page.getByRole('tab', { name });

/** Goes to an address inside the running app without reloading it, like an in-app link. */
async function visit(page: Page, url: string) {
  await page.evaluate((u) => { window.history.pushState({}, '', u); window.dispatchEvent(new PopStateEvent('popstate')); }, url);
  await settle(page);
}

async function reviewerInNrc(page: Page) {
  await signInAt(page, '/marketing/approvals', 'reviewer');
  const org = page.locator('li button', { hasText: 'NRC (simulation)' });
  if (await org.count()) { await org.click(); await settle(page); }
}

test('Approvals: a post opened from Decided goes back to Decided, by Back and by the breadcrumb', async ({ page }) => {
  test.skip(IN_DEVELOPMENT.approvals, 'approvals are in development (config/inDevelopment.ts)');
  await reviewerInNrc(page);
  await tab(page, /^Decided/).click();
  await expect(page).toHaveURL(/\/marketing\/approvals\?view=decided$/);

  // A post is named by its study and version in the list, so it is found by the post its link opens.
  const post = page.locator('a[href*="/sim-cr-0001"]').first();
  // The browser's Back button.
  await post.click();
  await expect(page).toHaveURL(/\/marketing\/approvals\/post\/sim-cr-0001$/);
  await page.goBack();
  await expect(tab(page, /^Decided/)).toHaveAttribute('aria-selected', 'true');

  // The breadcrumb at the top.
  await post.click();
  await page.getByRole('navigation', { name: /breadcrumb/i }).getByRole('link', { name: 'Approvals' }).click();
  await expect(page).toHaveURL(/\?view=decided$/);
  await expect(tab(page, /^Decided/)).toHaveAttribute('aria-selected', 'true');
});

test('Approvals: "Back to the queue" returns to the tab the post was opened from', async ({ page }) => {
  test.skip(IN_DEVELOPMENT.approvals, 'approvals are in development (config/inDevelopment.ts)');
  await reviewerInNrc(page);
  await page.getByRole('row').nth(1).getByRole('link').first().click();
  await expect(page.getByRole('link', { name: 'Back to the queue' })).toHaveAttribute('href', '/marketing/approvals');

  await visit(page, '/marketing/approvals?view=stale');
  await expect(tab(page, /^Out of date/)).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('row').nth(1).getByRole('link').first().click();
  await page.getByRole('link', { name: 'Back to the queue' }).click();
  await expect(tab(page, /^Out of date/)).toHaveAttribute('aria-selected', 'true');
});

test('a choice that is not one of the tabs falls back to the default tab', async ({ page }) => {
  test.skip(IN_DEVELOPMENT.approvals, 'approvals are in development (config/inDevelopment.ts)');
  await reviewerInNrc(page);
  await visit(page, '/marketing/approvals?view=nonsense');
  await expect(tab(page, /^Waiting for review/)).toHaveAttribute('aria-selected', 'true');
});

test('Team: the status tab survives leaving and coming back', async ({ page }) => {
  await signInAt(page, '/marketing/team', 'admin');
  await tab(page, /^Invited/).click();
  await expect(page).toHaveURL(/\/marketing\/team\?status=INVITED$/);
  await visit(page, '/marketing');
  await page.goBack();
  await settle(page);
  await expect(tab(page, /^Invited/)).toHaveAttribute('aria-selected', 'true');
});
