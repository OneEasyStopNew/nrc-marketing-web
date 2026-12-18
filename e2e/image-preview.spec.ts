import { expect, test, type Page } from '@playwright/test';
import { lightTheme, simTools, seen, signInAt } from './helpers';

/**
 * NRC-18 demo slice in simulation mode: the generated-image preview with its
 * provenance, renewal of an expired image link, and the states for an image
 * that cannot be shown. The simulation tools on the final preview make the
 * fake API answer the next image request with an expired link, a storage
 * outage or "not available to you".
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
  await simTools(page);
});
test.afterEach(() => {
  expect(pageErrors, 'page errors').toEqual([]);
});

const SEEDED = '/marketing/create/sim-cr-0001';
const preview = (page: Page) => page.getByRole('region', { name: 'Post preview' });
const ALT = /^Generated image for the brief: .+ \(placeholder picture\)$/;
const image = (page: Page) => preview(page).getByRole('img', { name: ALT });
/** The preview's status region: mounted for the component's life, so screen readers announce each change. */
const status = (page: Page) => preview(page).locator('[role="status"][data-image-status]');
/** Visible text only: the status region repeats the notice titles for screen readers. */
const shown = (page: Page, text: string | RegExp) => seen(page, text).and(page.locator(':not([role="status"]):not([role="status"] *)'));

/** The image is on screen and the browser actually drew it. */
async function expectDrawn(page: Page) {
  await expect(image(page)).toBeVisible();
  await expect.poll(() => image(page).evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
}

async function simulate(page: Page, tool: string) {
  await expectDrawn(page);
  await page.getByRole('button', { name: tool, exact: true }).click();
}

test('the seeded draft shows its image with where it came from', async ({ page }) => {
  await signInAt(page, `${SEEDED}/preview`, 'creator');
  await expectDrawn(page);
  await expect(seen(page, 'Placeholder picture, not a generated image')).toBeVisible();
  await expect(seen(page, /1080×1080 · .* · Checksum 515151515151/)).toBeVisible();

  // The composer shows the same image with its provenance under it.
  await page.getByRole('link', { name: 'Back to the draft' }).click();
  await expect(page.getByRole('img', { name: ALT })).toBeVisible();
  await expect(seen(page, 'Placeholder picture, not a generated image')).toBeVisible();
  await expect(seen(page, /Checksum 515151515151/)).toBeVisible();
});

test('the full-screen preview opens and closes from the keyboard', async ({ page }) => {
  test.skip(test.info().project.name === 'mobile', 'a phone has no Tab key; a tap shows Preview there');
  await signInAt(page, `${SEEDED}/preview`, 'creator');
  await expectDrawn(page);
  // Tab onto the image shows Preview (Astryx Overlay, hover mode); Tab again reaches it.
  await preview(page).locator('[data-image-focus]').focus();
  await expect(preview(page).getByRole('button', { name: 'Preview the image' })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(preview(page).getByRole('button', { name: 'Preview the image' })).toBeFocused();
  await page.keyboard.press('Enter');
  const viewer = page.getByRole('dialog').filter({ has: page.getByRole('img', { name: ALT }) });
  await expect(viewer.getByRole('img', { name: ALT })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
});

test('pointing at the image shows Preview, which opens the image full screen', async ({ page }) => {
  await signInAt(page, `${SEEDED}/preview`, 'creator');
  await expectDrawn(page);
  // A phone has no pointer to hover with: Astryx shows Preview when the image is tapped.
  if (test.info().project.name === 'mobile') await image(page).tap();
  else await image(page).hover();
  await preview(page).getByRole('button', { name: 'Preview the image' }).click();
  await expect(page.getByRole('dialog').getByRole('img', { name: ALT })).toBeVisible();
});

test('the image is at most 420px tall and stays on the screen (8 Dec 2026)', async ({ page }) => {
  await signInAt(page, `${SEEDED}/preview`, 'creator');
  await expectDrawn(page);
  const box = await image(page).boundingBox();
  expect(box).not.toBeNull();
  expect(box!.height).toBeLessThanOrEqual(421);
  expect(box!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
});

test('an expired image link is renewed automatically', async ({ page }) => {
  await signInAt(page, `${SEEDED}/preview`, 'creator');
  await simulate(page, 'Expire the image link');
  await expect(seen(page, 'The image link expired')).toBeVisible();
  await expectDrawn(page);
  await expect(image(page)).toHaveAttribute('src', /^data:image\/svg\+xml/);
  await expect(shown(page, 'The image could not be shown')).toHaveCount(0);
});

test('a renewed link that fails too shows an error with Try again, and Try again recovers', async ({ page }) => {
  await signInAt(page, `${SEEDED}/preview`, 'creator');
  await simulate(page, 'Expire the image link twice');
  await expect(shown(page, 'The image could not be shown')).toBeVisible();
  await expect(image(page)).toHaveCount(0);
  // It does not keep retrying on its own.
  await page.waitForTimeout(1500);
  await expect(shown(page, 'The image could not be shown')).toBeVisible();

  await preview(page).getByRole('button', { name: 'Try again' }).click();
  await expectDrawn(page);
  await expect(shown(page, 'The image could not be shown')).toHaveCount(0);
});

test('storage being down while renewing says so and offers Try again', async ({ page }) => {
  await signInAt(page, `${SEEDED}/preview`, 'creator');
  await simulate(page, 'Expire the link with storage unavailable');
  await expect(shown(page, 'The image is temporarily unavailable')).toBeVisible({ timeout: 15_000 });
  await preview(page).getByRole('button', { name: 'Try again' }).click();
  await expectDrawn(page);
});

test('an image from another organisation is not shown', async ({ page }) => {
  await signInAt(page, `${SEEDED}/preview`, 'creator');
  await simulate(page, 'Move the image to another organisation');
  await expect(shown(page, 'Image not available')).toBeVisible();
  await expect(seen(page, 'It does not exist, or it is not available to you in this organisation.')).toBeVisible();
  await expect(image(page)).toHaveCount(0);
  // Nothing about it is shown from the cache either.
  await expect(seen(page, /Checksum 515151515151/)).toHaveCount(0);
  await expect(seen(page, 'Not available', { exact: true })).toBeVisible();
});

test('the image is described by its brief, not by its version', async ({ page }) => {
  await signInAt(page, `${SEEDED}/preview`, 'creator');
  await expectDrawn(page);
  await expect(image(page)).not.toHaveAttribute('alt', /version/i);
});

test('the status region stays mounted and announces renewal failure', async ({ page }) => {
  await signInAt(page, `${SEEDED}/preview`, 'creator');
  await expectDrawn(page);
  // Present (and empty) while the image is shown, so a later message is announced as a change.
  await expect(status(page)).toHaveCount(1);
  await expect(status(page)).toHaveText('');
  await simulate(page, 'Expire the image link twice');
  await expect(status(page)).toHaveText('The image could not be shown');
  await preview(page).getByRole('button', { name: 'Try again' }).click();
  await expectDrawn(page);
  await expect(status(page)).toHaveText('');
});

test('storage being down is announced too', async ({ page }) => {
  await signInAt(page, `${SEEDED}/preview`, 'creator');
  await simulate(page, 'Expire the link with storage unavailable');
  await expect(status(page)).toHaveText('The image is temporarily unavailable', { timeout: 15_000 });
});

test('the Media panel shows the image edge to edge, at most 420px tall, with Preview (8 Dec 2026)', async ({ page }) => {
  await signInAt(page, '/marketing/media', 'creator');
  // The newest item is a video, so only the images are shown.
  await page.getByRole('radio', { name: 'Images' }).click();
  await expect(page.getByRole('button', { name: /^Sample study video/ })).toHaveCount(0);
  // The Open details button is a layer over the card; click the card, as media-upload.spec does.
  await page.getByRole('button', { name: /\. Open details$/ }).first().locator('xpath=..').click();
  const panel = page.getByRole('dialog');
  const picture = panel.locator('[data-image-focus] img');
  await expect(picture).toBeVisible();
  await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  const img = (await picture.boundingBox())!;
  const frame = (await panel.locator('[data-image-focus]').boundingBox())!;
  const whole = (await panel.boundingBox())!;
  expect(img.height).toBeLessThanOrEqual(421);
  // No space beside the image: it spans the panel (less a scrollbar at most).
  expect(Math.abs(frame.width - img.width)).toBeLessThanOrEqual(1);
  expect(img.width).toBeGreaterThanOrEqual(whole.width - 20);
  if (test.info().project.name === 'mobile') await picture.tap();
  else await picture.hover();
  await panel.getByRole('button', { name: 'Preview the image' }).click();
  await expect(page.getByRole('dialog').filter({ has: page.getByRole('img') }).last()).toBeVisible();
});
