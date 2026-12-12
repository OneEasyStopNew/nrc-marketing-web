import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { lightTheme, seen, signInAt } from './helpers';

/**
 * Usage and balance (NRC-44), in simulation against API PRs #83 and #122
 * (api/usage.ts). Estimated, reserved, billed and refunded amounts must never
 * be confused, and no count is promised without a current balance.
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const choose = async (page: Page, box: string, option: string) => {
  await page.getByRole('combobox', { name: box }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
};

test('the balance, what is reserved and what can be spent are shown apart', async ({ page }) => {
  await signInAt(page, '/marketing/usage', 'admin');
  await expect(page.getByRole('heading', { level: 1, name: 'Usage and balance' })).toBeVisible();
  await expect(seen(page, 'Balance now')).toBeVisible();
  await expect(seen(page, '$18.40').first()).toBeVisible();
  await expect(seen(page, 'Reserved', { exact: true }).first()).toBeVisible();
  await expect(seen(page, 'Allocation left')).toBeVisible();
  // API #122: 18.40 less 0.04 reserved and the 1.00 safety reserve, within the 23.65 allocation left.
  await expect(seen(page, '$17.36')).toBeVisible();
  await expect(seen(page, 'Balance less reservations and a $1.00 safety reserve, within the allocation.')).toBeVisible();
});

test('the forecast prices a plan against what can be spent, with retries counted', async ({ page }) => {
  await signInAt(page, '/marketing/usage', 'admin');
  await page.getByRole('button', { name: 'Check the plan' }).click();
  const result = page.getByLabel('Forecast result');
  // 10 usable images of model A at $0.02 to $0.04 an attempt, plus one retry in two: $0.30 to $0.60, within $17.36.
  await expect(result.getByText('Fits', { exact: true })).toBeVisible();
  await expect(result.getByText('$0.30 to $0.60').first()).toBeVisible();
  await expect(result.getByText('289 to 578 images')).toBeVisible();
  await expect(result.getByText('"This model alone" counts are alternatives.', { exact: false })).toBeVisible();
});

test('an old balance shows no forecast count, and its billing alert is open', async ({ page }) => {
  await signInAt(page, '/marketing/usage', 'reviewer');
  await page.locator('li button', { hasText: 'Partner company (simulation)' }).click();
  await expect(seen(page, 'This balance is not current')).toBeVisible();
  await expect(seen(page, 'Last known balance')).toBeVisible();
  await page.getByRole('button', { name: 'Check the plan' }).click();
  const result = page.getByLabel('Forecast result');
  await expect(result.getByText('Not known', { exact: true }).first()).toBeVisible();
  await expect(result.getByText('The console balance is too old to plan against.', { exact: false }).first()).toBeVisible();
  await expect(result.getByText(/^\d+ images$/)).toHaveCount(0);
  // The billing alerts list it as open, with the low balance ($2.10 is under $5.00); filtering to cleared ones hides them.
  await expect(seen(page, 'Billing alerts · 2 open')).toBeVisible();
  const alertRows = page.getByRole('table').filter({ hasText: 'Opened' });
  await expect(alertRows.getByText('Balance figure is old', { exact: true })).toBeVisible();
  await expect(alertRows.getByText('Low balance', { exact: true })).toBeVisible();
  await choose(page, 'State', 'Cleared');
  await expect(seen(page, 'No alerts match')).toBeVisible();
  await expect(seen(page, 'No attempts').first()).toBeVisible();
});

test('an administrator sets the monthly cap and what is left follows it', async ({ page }) => {
  await signInAt(page, '/marketing/usage', 'admin');
  await page.getByRole('button', { name: 'Monthly allocation' }).click();
  const form = page.getByRole('dialog', { name: 'Monthly allocation' });
  await expect(form.getByLabel('This month')).toContainText('$25.00');
  await form.getByRole('textbox', { name: /Monthly cap/ }).fill('30');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(seen(page, 'Monthly cap saved')).toBeVisible();
  // 30.00 less 1.31 billed and 0.04 reserved.
  await expect(seen(page, '$28.65').first()).toBeVisible();
});

test('a reviewer sees the allocation but cannot change it', async ({ page }) => {
  await signInAt(page, '/marketing/usage', 'reviewer');
  await page.locator('li button', { hasText: 'NRC (simulation)' }).click();
  await expect(seen(page, 'Allocation left')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Monthly allocation' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Record balance' })).toHaveCount(0);
});

test('every attempt keeps its estimate, bill and refund apart, and the statement matches', async ({ page }) => {
  await signInAt(page, '/marketing/usage', 'admin');
  const totals = page.getByLabel('Totals for the filtered attempts');
  await expect(totals).toContainText('11');
  await expect(totals).toContainText('$2.12'); // confirmed only
  await expect(totals).toContainText('$0.06'); // refunded
  await expect(totals).toContainText('1 attempt: not in the billed total');
  await expect(seen(page, 'Reserved, not billed yet').first()).toBeVisible();
  await expect(seen(page, 'Billing unknown').first()).toBeVisible();

  // Filtering by post narrows the list and the totals.
  await page.getByRole('textbox', { name: 'Post' }).fill('sim-cr-0003');
  await expect(totals).toContainText('3');
  await expect(seen(page, 'Rejected by validation', { exact: false }).first()).toBeVisible();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download CSV' }).click();
  const file = await (await download).path();
  const csv = await readFile(file, 'utf8');
  const lines = csv.split('\r\n');
  expect(lines[0]).toContain('"Estimated USD","Confirmed USD","Refunded USD"');
  expect(lines).toHaveLength(4);
  expect(csv).toContain('"0.06"');
});

test('a draft shows what its generation cost across attempts', async ({ page }) => {
  await signInAt(page, '/marketing/create/sim-cr-0001', 'creator');
  const card = page.getByRole('list', { name: 'Generation attempts for this post' });
  await expect(card.getByRole('listitem')).toHaveCount(3);
  await expect(seen(page, 'Rejected by validation', { exact: false }).first()).toBeVisible();
  await expect(seen(page, '$0.08')).toBeVisible();
});

test('an administrator records the console balance and the page shows it', async ({ page }) => {
  await signInAt(page, '/marketing/usage', 'admin');
  await page.getByRole('button', { name: 'Record balance' }).click();
  const form = page.getByRole('dialog', { name: 'Record balance' });
  await form.getByRole('textbox', { name: /Amount/ }).fill('42');
  await form.getByRole('button', { name: 'Record' }).click();
  await expect(seen(page, 'Balance recorded')).toBeVisible();
  await expect(seen(page, '$42.00').first()).toBeVisible();
});
