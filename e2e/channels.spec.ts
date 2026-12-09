import { expect, test, type Page } from '@playwright/test';
import { lightTheme, seen, signInAt } from './helpers';

/**
 * The publishing planner (NRC-39, NRC-24) in simulation. Schedule a post picks an approved post and
 * opens its Publish page; the approval decides the accounts. The calendar moves and fills in times.
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const pickApproved = async (page: Page, id: string) => {
  const box = page.getByRole('dialog', { name: 'Schedule a post' }).getByRole('combobox', { name: /Approved post/ });
  await box.click();
  await box.fill(id);
  await page.getByRole('option', { name: new RegExp(id) }).first().click();
};

test('Schedule a post only picks an approved post, then opens its Publish page with the accounts the reviewer approved', async ({ page }) => {
  await signInAt(page, '/marketing/publications/planner', 'publisher');
  await page.getByRole('button', { name: 'Schedule a post' }).click();
  const dialog = page.getByRole('dialog', { name: 'Schedule a post' });
  // Accounts are no longer chosen here: the approval decides them.
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await expect(seen(page, 'Choose an approved post.')).toBeVisible();
  await pickApproved(page, 'sim-cr-0003');
  await expect(dialog.getByLabel(/^Chosen post sim-cr-0003/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await page.waitForURL(/\/marketing\/publications\/publish\/sim-cr-0003$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Publish post' })).toBeVisible();
  await expect(page.getByLabel('What will be published')).toContainText('NRC Research (simulation page)');
  await expect(page.getByLabel('When').getByRole('radio', { name: 'Now' })).toBeChecked();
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

test('the calendar week shows the hours, and a free day opens Schedule a post and the Publish page has its date filled in', async ({ page }) => {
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
  await pickApproved(page, 'sim-cr-0003');
  await page.getByRole('dialog', { name: 'Schedule a post' }).getByRole('button', { name: 'Continue' }).click();
  await page.waitForURL(/\/marketing\/publications\/publish\/sim-cr-0003\?at=/);
  const when = page.getByLabel('When');
  await expect(when.getByRole('radio', { name: 'At a set time' })).toBeChecked();
  // Desktop shows the Astryx date field; small screens show the native date picker.
  const field = when.getByRole('combobox', { name: /Date and time/ });
  if (await field.count()) await expect(field).toHaveValue(/\w+ 10, \d{4}/);
  else await expect(when.locator('input[type="date"]').first()).toHaveValue(/-10$/);
});
