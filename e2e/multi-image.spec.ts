import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { auditLayout, seen, signInAt } from './helpers';

/**
 * Several images in one post (NRC-32, Dinesh's API PR #100), in simulation: the draft lists two of
 * its images in order, each image is checked on its own, the reviewer sees each image with its own
 * result and approves that list, and the post is published as one multi-image post. An account
 * that cannot take the post is marked not available. The fake keeps the image list in the page, so
 * the journey stays in one page load and moves between screens inside the app.
 */

let pageErrors: string[] = [];
test.beforeEach(({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const DRAFT = '/marketing/create/sim-cr-0001';
const REVIEW = '/marketing/approvals/post/sim-cr-0001';
const FB1 = 'sim-acc-fb-1';
const IG1 = 'sim-acc-ig-1';

/** Moves inside the app (no reload): simulation tokens and the fake's lists live in this page. */
const go = (page: Page, path: string) => page.evaluate((p) => { window.history.pushState({}, '', p); window.dispatchEvent(new PopStateEvent('popstate')); }, path);

/**
 * Audits the screen and, when EVIDENCE_DIR is set, keeps a picture for the change's evidence. The app
 * scrolls inside its page area, so the part this change adds is scrolled to the top first.
 */
const check = async (page: Page, testInfo: TestInfo, theme: string, name: string, focus?: Locator) => {
  if (focus) await focus.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  const r = await auditLayout(page, testInfo, `${name}-${theme}`);
  expect(r.issues, `${name} layout issues`).toEqual([]);
  const dir = process.env.EVIDENCE_DIR;
  if (dir) await page.screenshot({ path: `${dir}/${testInfo.project.name}-${theme}-${name}.png`, fullPage: true });
};

for (const theme of ['light', 'dark'] as const) {
  test(`several images: pick and order them, check each, review each, publish one post (${theme})`, async ({ page }, testInfo) => {
    test.skip(theme === 'dark' && testInfo.project.name !== 'desktop', 'dark mode is checked at desktop width');
    test.setTimeout(120_000);
    await page.addInitScript((t) => { try { localStorage.setItem('theme', t); } catch { /* opaque-origin frame */ } }, theme);
    // The administrator publishes too, so first they join the access group that may publish on the
    // Facebook page's social set (the way the publish check's refusal tells them to).
    await signInAt(page, '/marketing/social-sets', 'admin');
    await page.getByRole('tab', { name: 'Access groups' }).click();
    await page.getByRole('row').filter({ hasText: 'Publishers (simulation)' }).first().click();
    const group = page.getByRole('dialog', { name: 'Publishers (simulation)' });
    // A person is found by name and picked; the id goes to the API.
    await group.getByRole('combobox', { name: /^Add a person/ }).fill('Sim Admin');
    await page.getByRole('option', { name: 'Sim Administrator' }).click();
    await group.getByRole('button', { name: 'Add', exact: true }).first().click();
    await expect(group.getByRole('button', { name: 'Take Sim Administrator out of this group' })).toBeVisible();
    await group.getByRole('button', { name: 'Close' }).first().click();
    await go(page, DRAFT);

    // A one-image draft: the step offers to add images.
    const step = page.getByRole('list', { name: 'Images in this post' });
    await expect(seen(page, 'One image', { exact: true })).toBeVisible();

    // A second image for this version.
    await page.getByRole('radio', { name: 'No text', exact: true }).check();
    await page.getByRole('button', { name: /^Generate (image|again)$/ }).click();
    // "Image ready" already shows for the first image, so wait for the job to say the new one is saved.
    await expect(page.getByRole('status').filter({ hasText: 'Image generation: The image is saved' })).toHaveCount(1, { timeout: 20_000 });

    // Pick both, newest first, then put them in order and save the list.
    await page.getByRole('button', { name: 'Add images' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add images' });
    await dialog.getByRole('checkbox').nth(0).check();
    // GET /media has no draft filter yet, so the draft's older image can be on a later library page;
    // what is ticked stays ticked across pages.
    const unticked = dialog.getByRole('checkbox', { checked: false });
    for (let n = 2; n < 12 && await unticked.count() === 0; n += 1) {
      await dialog.getByRole('button', { name: 'Go to next page' }).click();
      await expect(dialog.getByText(new RegExp(`page ${n}$`))).toBeVisible();
    }
    await unticked.first().check();
    await dialog.getByRole('button', { name: 'Add 2 images' }).click();
    await expect(dialog).toHaveCount(0);
    // Not saved yet, so no check result is shown for either.
    await expect(step.getByText('Not saved')).toHaveCount(2);
    await page.getByRole('button', { name: 'Move Image 1 down' }).click();
    await page.getByRole('button', { name: 'Save images' }).click();
    await expect(seen(page, '2 images saved in this order').first()).toBeVisible();
    await expect(step.getByText('Not checked')).toHaveCount(2);
    await check(page, testInfo, theme, '1-draft-images', page.getByRole('heading', { level: 2, name: 'Images in this post' }));

    // "Validate version 3" checks the brief, the caption and the newest image together.
    await page.getByRole('button', { name: 'Validate version 3' }).click();
    await expect(page).toHaveURL(/\/marketing\/validation\/sim-cr-0001\//);
    await expect(seen(page, 'Passed the assessed checks').first()).toBeVisible({ timeout: 20_000 });
    await page.getByRole('link', { name: 'Back to the draft' }).click();
    await expect(step.getByText('Passed')).toHaveCount(1, { timeout: 20_000 });

    // The other image is checked on its own: its result opens, then back to the draft.
    await step.getByRole('button', { name: 'Check' }).click();
    await expect(page).toHaveURL(/\/marketing\/validation\/sim-cr-0001\//);
    await expect(seen(page, 'Passed the assessed checks').first()).toBeVisible({ timeout: 20_000 });
    await page.getByRole('link', { name: 'Back to the draft' }).click();
    await expect(step.getByText('Passed')).toHaveCount(2, { timeout: 20_000 });
    await check(page, testInfo, theme, '2-draft-checked', page.getByRole('heading', { level: 2, name: 'Images in this post' }));

    // Review: an Instagram account cannot take this Facebook post, so it is marked not available.
    await go(page, `${REVIEW}?account=${FB1}&account=${IG1}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Review post' })).toBeVisible();
    await expect(page.getByText('Not available', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: /^Drop / }).click();
    await expect(page.getByText('Not available', { exact: true })).toHaveCount(0);

    // Each image with its own result, in order; the reviewer approves exactly this list.
    const images = page.getByRole('region', { name: 'Images in this post' });
    await expect(images.getByRole('heading', { name: 'Images in this post (2)' })).toBeVisible();
    await expect(images.getByText('Passed')).toHaveCount(2);
    await expect(page.getByRole('region', { name: 'Checks' }).getByText('Image 2', { exact: true })).toBeVisible();
    // The decision buttons turn on once the review is read again after Drop; audit them settled.
    await expect(page.getByRole('button', { name: 'Approve', exact: true })).not.toHaveAttribute('aria-disabled', 'true');
    await page.waitForTimeout(400);
    await check(page, testInfo, theme, '3-review', images);
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    await page.getByRole('button', { name: 'Record decision' }).click();
    await expect(page.getByRole('region', { name: 'Approval status' }).getByText('Approved', { exact: true })).toBeVisible();

    // Publish: one post with both images, in the approved order.
    await page.getByRole('link', { name: 'Publish this post' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Publish post' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'What will be published' }).getByText('2 images', { exact: true })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Images in this post' })).toBeVisible();
    await check(page, testInfo, theme, '4-publish', page.getByRole('region', { name: 'What will be published' }));
    await page.getByRole('button', { name: 'Publish now' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Publication' })).toBeVisible();
    await expect(seen(page, 'Published in the simulator').first()).toBeVisible({ timeout: 20_000 });
    await check(page, testInfo, theme, '5-published');
  });
}
