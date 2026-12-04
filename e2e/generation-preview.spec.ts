import { expect, test, type Page } from '@playwright/test';
import { lightTheme, seen, signInAt } from './helpers';

/**
 * How a running image job looks, in simulation mode (the "Generating 3"
 * design): the line that says what the server is doing shimmers and the current
 * part of the five-part bar shimmers. The post preview shows the glass loading on
 * the picture area until the job ends, so the preview itself says a picture is
 * coming. The seeded draft
 * sim-cr-0001 is at version 3 with a current PASS result (local
 * src/mocks/data.ts).
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const SEEDED = '/marketing/create/sim-cr-0001';
const generate = (page: Page) => page.getByRole('button', { name: /^Generate (image|again)$/ });
const bar = (page: Page) => page.getByRole('progressbar', { name: 'Image generation progress' });
/**
 * The glass loading on the preview's picture area ("Create post flow" prototype, 3 Dec 2026):
 * a status line that says a new image is coming, then the job's real step.
 */
const previewLoading = (page: Page) => page.locator('[data-gen="loading"]').getByRole('status');
/** The line that says what the server is doing now. */
const nowLine = (page: Page) => seen(page, /^(Waiting to start|Sending the brief to the image service|The image is being generated|Saving the image)$/).first();
const animationOf = (el: Element) => getComputedStyle(el.closest('.live-text') ?? el).animationName;

async function startGenerating(page: Page) {
  await signInAt(page, SEEDED, 'creator');
  await expect(seen(page, 'Allowed', { exact: true })).toBeVisible();
  await page.getByRole('radio', { name: 'No text', exact: true }).check();
  await generate(page).click();
  await expect(bar(page)).toBeVisible();
}

test('a running job shimmers its text and the bar, and the preview shows a circle until the image is ready', async ({ page }) => {
  await startGenerating(page);

  expect(await nowLine(page).evaluate(animationOf)).toBe('live-shimmer');
  const current = bar(page).locator('[data-part=current]');
  await expect(current).toHaveCount(1);
  expect(await current.evaluate((el) => getComputedStyle(el).animationName)).toBe('live-shimmer');
  // The strip in the Image step is the one progress bar; the preview shows the glass loading,
  // which says what is happening (this draft already has a picture, so a new one is coming).
  await expect(previewLoading(page)).toHaveText(/^(Generating a new image|Waiting to start|Sending the brief to the image service|The image is being generated|Saving the image)…$/);
  await expect(page.getByRole('progressbar')).toHaveCount(1);

  await expect(seen(page, 'Image ready')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('progressbar')).toHaveCount(0);
  await expect(previewLoading(page)).toHaveCount(0);
  await expect(page.getByRole('img', { name: /^Generated image for the brief: .+ \(placeholder picture\)$/ })).toBeVisible();
});

test('the parts of the bar fill in order as the job moves on', async ({ page }) => {
  await startGenerating(page);
  // Whatever step the job is on: everything before it is done, everything after is still to come.
  const states = await bar(page).locator('[data-part]').evaluateAll((els) => els.map((el) => el.getAttribute('data-part')));
  expect(states).toHaveLength(5);
  const at = states.indexOf('current');
  expect(at).toBeGreaterThanOrEqual(0);
  expect(states.slice(0, at).every((s) => s === 'done')).toBe(true);
  expect(states.slice(at + 1).every((s) => s === 'upcoming')).toBe(true);
});

test('with reduced motion the text and the bar stand still and the text stays readable', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await startGenerating(page);

  expect(await nowLine(page).evaluate(animationOf)).toBe('none');
  expect(await bar(page).locator('[data-part=current]').evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
  // The moving shine paints the letters through the background; standing still they are painted in the text colour again.
  const fill = await nowLine(page).evaluate((el) => getComputedStyle(el.closest('.live-text') ?? el).webkitTextFillColor);
  expect(fill).not.toBe('rgba(0, 0, 0, 0)');
});

test('the strip and the preview loading go away when the generation is stopped', async ({ page }) => {
  await startGenerating(page);

  await expect(previewLoading(page)).toBeVisible();
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await page.getByRole('button', { name: 'Stop generating' }).click();
  await expect(seen(page, 'Stopped', { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('progressbar')).toHaveCount(0);
  await expect(previewLoading(page)).toHaveCount(0);
});
