import { expect, test } from '@playwright/test';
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
