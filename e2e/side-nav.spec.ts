import { expect, test, type Page } from '@playwright/test';
import { lightTheme, navOf, signInAt } from './helpers';

/**
 * The open side menu is as wide as its longest label plus the same padding
 * the icons have on the left: no label is cut, and there is no empty band
 * to the right of the labels (reported from staging, 7 Dec 2026).
 */

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'On a phone the menu is a drawer, not the side rail.');
  await lightTheme(page);
});

test('the open menu fits its longest label plus the left padding', async ({ page }) => {
  // The administrator sees the most items, including "Connected accounts", the longest label.
  // On its own page the label is bold (the selected item), so it is at its widest.
  await signInAt(page, '/marketing/publications', 'admin');
  const nav = navOf(page).first();
  await expect(nav.getByRole('link', { name: 'Scheduled and published', exact: true })).toBeVisible();

  const m = await nav.evaluate((el) => {
    const box = el.getBoundingClientRect();
    let labelRight = 0;
    let iconLeft = Infinity;
    for (const link of el.querySelectorAll('a')) {
      const svg = link.querySelector('svg');
      if (svg) iconLeft = Math.min(iconLeft, svg.getBoundingClientRect().left - box.left);
      const walker = document.createTreeWalker(link, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!n.textContent?.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        // A range measures the whole text, even the part an ellipsis hides.
        labelRight = Math.max(labelRight, range.getBoundingClientRect().right - box.left);
      }
    }
    return { width: box.width, labelRight, iconLeft };
  });
  const rightPadding = m.width - m.labelRight;
  test.info().annotations.push({ type: 'menu', description: JSON.stringify({ ...m, rightPadding }) });

  // No label is cut.
  expect(rightPadding).toBeGreaterThanOrEqual(m.iconLeft);
  // No wide empty band: the space after the longest label is about the space before the icons.
  expect(rightPadding).toBeLessThanOrEqual(m.iconLeft + 16);
});

/** Folded, the menu is 48px wide (review of web #65). */
async function fold(page: Page) {
  await page.getByRole('button', { name: 'Collapse', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
}

test('folded, Create post is a blue plus button named "Create post" that opens the two ways to start', async ({ page }) => {
  await signInAt(page, '/marketing', 'creator');
  await fold(page);
  const create = page.getByRole('button', { name: 'Create post' });
  await expect(create).toHaveCount(1);
  // Icon only: no cut text such as "reate po" in the 48px rail.
  await expect(create).not.toContainText('Create post');
  await create.click();
  await expect(page.getByRole('menuitem', { name: /^Create with AI/ })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /^Check a post I already have/ })).toBeVisible();
  // Unfolded again, the full button is back.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Expand sidebar' }).click();
  await expect(page.getByRole('button', { name: 'Create post' })).toContainText('Create post');
});

test('folded, a group pop-out starts with the group name as its title, set apart from the pages', async ({ page }) => {
  await signInAt(page, '/marketing', 'admin');
  await fold(page);
  await navOf(page).first().getByRole('button', { name: 'Publishing' }).hover();
  const popout = page.getByRole('dialog', { name: 'Publishing submenu' });
  await expect(popout).toBeVisible();
  // The rule in src/index.css relies on Astryx's markup: the first line is the group's name.
  // If Astryx changes that markup, this test fails instead of the title quietly losing its look.
  const title = await popout.evaluate((el) => {
    const first = el.querySelector<HTMLElement>(':scope > div > div:first-child');
    if (!first) return null;
    const css = getComputedStyle(first);
    return { text: first.textContent?.trim(), weight: Number(css.fontWeight), line: css.borderBottomStyle };
  });
  expect(title?.text).toBe('Publishing');
  expect(title?.weight).toBeGreaterThanOrEqual(600);
  expect(title?.line).toBe('solid');
  await expect(popout.getByRole('link', { name: 'Needs approval' })).toBeVisible();
});
