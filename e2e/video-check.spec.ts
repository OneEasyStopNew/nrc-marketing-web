import { expect, test } from '@playwright/test';
import { lightTheme, simTools, signInAt } from './helpers';

/**
 * NRC-19 "Check a video" in simulation mode (fixtures from the local src/mocks/data.ts): the seeded
 * draft sim-cr-0001 is in Study A, which has the sample video "Sample study video (simulation).mp4".
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
  await simTools(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

// Skipped (15 Dec 2026): Create with AI no longer offers "Check a video" from Media; uploads belong to
// "Check a post I already have". The generated clip is checked with "Validate the video" (e2e/video-generation.spec.ts).
test.skip('a creator checks a study video from Create post and sees each finding at its time, with a player that fits', async ({ page }) => {
  await signInAt(page, '/marketing/create/sim-cr-0001', 'creator');
  // Not under the image: only once the post is a video (Praneeth, 10 Dec 2026).
  await expect(page.getByRole('radiogroup', { name: 'Media' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Check a video' })).toHaveCount(0);
  await page.getByRole('radio', { name: 'Video', exact: true }).check();
  await page.getByRole('button', { name: 'Check a video' }).click();
  const picker = page.getByRole('dialog', { name: 'Check a video' });
  await picker.getByRole('radio', { name: /Sample study video \(simulation\)\.mp4/ }).check();
  await picker.getByRole('button', { name: 'Check this video' }).click();

  const video = page.getByLabel('The video that was checked');
  await expect(video).toBeVisible({ timeout: 20_000 });
  await expect(video).toHaveJSProperty('controls', true);
  await expect(video).toHaveJSProperty('muted', false);
  await expect(video).toHaveJSProperty('autoplay', false);
  const box = await video.boundingBox();
  expect(box?.height ?? Infinity).toBeLessThanOrEqual(421);

  const findings = page.getByLabel('Findings in time');
  await expect(findings).toBeVisible();
  // A time button moves the player to that moment.
  const jump = findings.getByRole('button', { name: /^Play from / }).first();
  await jump.click();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0);
  await expect(page.getByLabel('What was examined')).toBeVisible();
});
