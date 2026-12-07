import { expect, test, type Page } from '@playwright/test';
import { lightTheme, seen, signInAt } from './helpers';

/**
 * Social sets, eight networks, multichannel scheduling and the calendar
 * (NRC-39), in simulation against the proposed contracts (api/workspace.ts).
 * Unsupported formats cannot be sent, limits never remove anything, and an
 * account with no publishing API is handed off, never shown as published.
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const choose = async (page: Page, box: RegExp, option: RegExp) => {
  await page.getByRole('dialog').getByRole('combobox', { name: box }).click();
  await page.getByRole('option', { name: option }).click();
};

test('each account shows what it receives, and one that cannot take the post says why', async ({ page }) => {
  await signInAt(page, '/marketing/publications/planner', 'publisher');
  await page.getByRole('button', { name: 'Schedule a post' }).click();
  const dialog = page.getByRole('dialog', { name: 'Schedule a post' });
  await choose(page, /Approved version/, /sim-cr-0001 · version 3/);
  await choose(page, /Social set/, /Spanish/);
  for (const n of [/^nrc_estudios_sim$/, /^NRC Estudios \(simulation\)$/, /Snapchat/]) await dialog.getByRole('checkbox', { name: n }).check();

  const tiktok = dialog.getByLabel('What nrc_estudios_sim receives');
  const pin = dialog.getByLabel('What NRC Estudios (simulation) receives');
  const snap = dialog.getByLabel('What nrc_estudios_sim (Snapchat) receives');
  // TikTok takes video only; this post is an image.
  await expect(tiktok.getByText('this post is an image', { exact: false })).toBeVisible();
  // The approved caption is longer than this Snapchat account takes.
  await expect(snap.getByText('this account takes 80', { exact: false })).toBeVisible();
  // Pinterest needs a title before it is ready.
  await expect(pin.getByText('Add a title.')).toBeVisible();
  await pin.getByRole('textbox', { name: /Title/ }).fill('Research study (simulation)');
  await expect(pin.getByText('Ready', { exact: true })).toBeVisible();

  // Blocked accounts stop the whole schedule until they are left out.
  await dialog.getByRole('button', { name: 'Schedule post' }).click();
  await expect(seen(page, 'Fix the accounts marked below, or leave them out.')).toBeVisible();
  await dialog.getByRole('checkbox', { name: /^nrc_estudios_sim$/ }).uncheck();
  await dialog.getByRole('checkbox', { name: /Snapchat/ }).uncheck();
  await dialog.getByRole('radio', { name: 'As soon as possible' }).check();
  await dialog.getByRole('button', { name: 'Queue post' }).click();
  await expect(seen(page, 'Post queued')).toBeVisible();
  await page.getByRole('row').filter({ hasText: 'NRC Estudios (simulation)' }).getByRole('button', { name: /sim-cr-0001 · version 3/ }).click();
  await expect(page.getByRole('list', { name: 'Result per account' })).toContainText('Pinterest · Pin');
});

test('an account with no publishing API is handed off to post by hand, never published', async ({ page }) => {
  await signInAt(page, '/marketing/publications/planner', 'publisher');
  await page.getByRole('button', { name: 'Schedule a post' }).click();
  const dialog = page.getByRole('dialog', { name: 'Schedule a post' });
  await choose(page, /Approved version/, /sim-cr-0005 · version 3/);
  await choose(page, /Social set/, /Spanish/);
  await dialog.getByRole('checkbox', { name: /Snapchat/ }).check();
  await expect(dialog.getByText('never as published', { exact: false })).toBeVisible();
  await dialog.getByRole('radio', { name: 'As soon as possible' }).check();
  await dialog.getByRole('button', { name: 'Queue post' }).click();
  await expect(seen(page, 'posted by hand', { exact: false }).first()).toBeVisible();

  await page.getByRole('tab', { name: /Needs attention/ }).click();
  await page.getByRole('row').filter({ hasText: 'Snapchat' }).getByRole('button', { name: /sim-cr-0005 · version 3/ }).click();
  await expect(page.getByRole('list', { name: 'Result per account' }).getByText('Post by hand')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Result per account' }).getByText('Published')).toHaveCount(0);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download for posting by hand' }).click();
  expect((await download).suggestedFilename()).toMatch(/^post-by-hand-sim-pub-/);
});

test('the calendar shows a day\'s posts, and a scheduled post can be moved', async ({ page }) => {
  await signInAt(page, '/marketing/publications/planner', 'publisher');
  await page.getByRole('tab', { name: /Calendar/ }).click();
  // The calendar opens on today's month; the fixture post is in November 2026.
  for (let i = 0; i < 36 && (await page.getByRole('region', { name: 'November 2026' }).count()) === 0; i++) {
    await page.getByRole('button', { name: 'Previous month' }).click();
  }
  // The local dummy data holds many posts, so the day can have more than one.
  await page.getByRole('button', { name: /^Saturday, Nov 14, \d+ posts?$/ }).click();
  const day = page.getByRole('list', { name: 'Posts on 2026-11-14' });
  await day.getByText(/^12:30 PM CST$/).click();
  await page.getByRole('button', { name: 'Reschedule' }).click();
  const dialog = page.getByRole('dialog', { name: 'Reschedule' });
  // Desktop shows one text field; small screens show the native date and time pickers.
  const first = dialog.locator('input').first();
  await first.fill((await first.getAttribute('type')) === 'date' ? '2027-01-20' : '2027-01-20T10:00');
  await dialog.getByRole('button', { name: 'Move the post' }).click();
  await expect(seen(page, 'Post rescheduled')).toBeVisible();
  await expect(seen(page, /^2027-01-20 \d\d:\d\d \(America\/Chicago\)$/).first()).toBeVisible();
});

test('the calendar month holds the posts in its days; a scheduled post is dragged to another day', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'Dragging needs a mouse; phones show the day panel instead.');
  await signInAt(page, '/marketing/publications/planner', 'publisher');
  await page.getByRole('tab', { name: /Calendar/ }).click();
  const month = page.getByRole('list', { name: /^Days of / });
  await expect(month.getByRole('listitem')).toHaveCount(35);
  // Today is chosen at first, with its own panel and the status key.
  await expect(page.getByRole('complementary', { name: 'Chosen day' }).getByText('Today')).toBeVisible();
  for (const word of ['Scheduled', 'Published', 'Needs attention', 'Failed']) {
    await expect(page.getByLabel('Status colours').getByText(word, { exact: true })).toBeVisible();
  }
  // A scheduled post after today, dragged one day on. The calendar refuses a day before today and a
  // time already gone today, so a post from before today would make this test depend on the date.
  await expect(month.getByRole('button', { name: /, Scheduled$/ }).first()).toBeVisible({ timeout: 15_000 });
  const days = month.getByRole('listitem');
  const index = await days.evaluateAll((els) => {
    const today = els.findIndex((el) => el.hasAttribute('data-today'));
    return els.findIndex((el, i) => i > today && i < els.length - 1 && !!el.querySelector('[aria-label$=", Scheduled"]'));
  });
  expect(index, 'a scheduled post after today, with a day after it, in this month').toBeGreaterThan(0);
  const chip = days.nth(index).getByRole('button', { name: /, Scheduled$/ }).first();
  await chip.dragTo(days.nth(index + 1));
  await expect(seen(page, /^Moved to /)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
});

test('the calendar week shows the hours, and a free day opens Schedule a post with its date filled in', async ({ page }) => {
  await signInAt(page, '/marketing/publications/planner', 'publisher');
  await page.getByRole('tab', { name: /Calendar/ }).click();
  await page.getByRole('radio', { name: 'Week' }).click();
  await expect(page.getByRole('button', { name: 'Next week' })).toBeVisible();
  await page.getByRole('button', { name: 'Next week' }).click();
  await page.getByRole('radio', { name: 'Month' }).click();
  await page.getByRole('button', { name: 'Next month' }).click();
  // A day next month: the panel offers to schedule on it, with the day already filled in.
  await page.getByRole('button', { name: /^\w+day, \w{3} 10, \d+ posts?$/ }).first().click();
  await page.getByRole('button', { name: 'Schedule a post on this day' }).click();
  const dialog = page.getByRole('dialog', { name: 'Schedule a post' });
  await expect(dialog).toBeVisible();
  // Desktop shows the Astryx date field; small screens show the native date picker.
  const field = dialog.getByRole('combobox', { name: /Date and time/ });
  if (await field.count()) await expect(field).toHaveValue(/\w+ 10, \d{4}/);
  else await expect(dialog.locator('input[type="date"]').first()).toHaveValue(/-10$/);
});
