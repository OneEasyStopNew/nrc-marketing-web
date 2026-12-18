import { expect, test, type Page } from '@playwright/test';
import { auditLayout, lightTheme, seen, settle, signInAt } from './helpers';

/**
 * Video generation in Create post (NRC-10 on Firoz's API PR #108, not merged), in simulation:
 * step 3 asks Image or Video; for a video, step 4 offers model, length, shape, sound and the
 * model's resolution from PR #108's sample list, and the fake job ends with the local sample video.
 * The seeded draft sim-cr-0001 is at version 3 with a current PASS result.
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const SEEDED = '/marketing/create/sim-cr-0001';
const shoot = (page: Page, name: string) => page.screenshot({ path: `e2e-results/video-generation/${name}.png`, fullPage: true });

test('Video in step 3 swaps the text question for the video inputs, and a video is generated', async ({ page }, testInfo) => {
  await signInAt(page, SEEDED, 'creator');
  await expect(seen(page, 'Allowed', { exact: true })).toBeVisible();
  const project = testInfo.project.name;

  // Image first: the question about text on the image is there.
  await expect(page.getByRole('radiogroup', { name: 'Media' })).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: 'Will the image show text?' })).toBeVisible();
  await settle(page);
  await shoot(page, `${project}-1-image`);

  // The info icon by Media explains Image and Video.
  await page.getByRole('button', { name: 'About Media' }).hover();
  await expect(page.getByRole('tooltip')).toContainText('Video: step 4 makes a short clip');
  await page.screenshot({ path: `e2e-results/video-generation/${project}-1b-media-tooltip.png` });
  await page.mouse.move(0, 0);

  await page.getByRole('radio', { name: 'Video', exact: true }).check();
  await expect(page.getByRole('radiogroup', { name: 'Will the image show text?' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /Video/ })).toBeVisible();
  const generate = page.getByRole('button', { name: 'Generate video' });
  await expect(generate).toBeEnabled();
  await expect(page.getByRole('combobox', { name: /Resolution/ })).toContainText('720p');

  await page.getByRole('combobox', { name: /Shape/ }).click();
  await page.getByRole('option', { name: 'Wide 16:9' }).click();
  await page.getByRole('radiogroup', { name: 'Sound' }).getByRole('radio', { name: 'On', exact: true }).check();
  // Kling 3.0 Std, 3 seconds, with sound: 3 × $0.1071.
  await expect(seen(page, '$0.32')).toBeVisible();
  await settle(page);
  await shoot(page, `${project}-2-video-inputs`);
  // Each project audits at its own width (1440, 1280, 390), as layout.spec.ts does.
  const audit = await auditLayout(page, testInfo, `video-inputs-${project}`);
  expect(audit.issues, `layout on ${project}`).toEqual([]);

  await generate.click();
  await expect(seen(page, /The video is being generated|Waiting to start/).first()).toBeVisible();
  await expect(seen(page, 'The video is made')).toBeVisible({ timeout: 15_000 });
  // The video also shows in the post preview: the first player is enough.
  const player = page.getByLabel('Generated video for version 3').first();
  await expect(player).toBeVisible();
  await player.scrollIntoViewIfNeeded();
  await expect(seen(page, 'Wide 16:9').last()).toBeVisible();
  await expect(seen(page, 'With sound').last()).toBeVisible();
  await settle(page);
  await shoot(page, `${project}-3-video-made`);
});

test('the video inputs in dark mode', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'dark mode is checked at desktop width');
  await page.addInitScript(() => { try { localStorage.setItem('theme', 'dark'); } catch { /* opaque-origin frame */ } });
  await signInAt(page, SEEDED, 'creator');
  await page.getByRole('radio', { name: 'Video', exact: true }).check();
  await expect(page.getByRole('button', { name: 'Generate video' })).toBeEnabled();
  await settle(page);
  await shoot(page, 'desktop-4-video-inputs-dark');
  const audit = await auditLayout(page, testInfo, 'video-inputs-dark');
  expect(audit.issues, 'dark layout').toEqual([]);
});

test('Video chosen before Create draft stays chosen on the new draft (it switched back to Image, 15 Dec 2026)', async ({ page }) => {
  await signInAt(page, '/marketing/create', 'creator');
  await page.getByRole('radio', { name: 'Video', exact: true }).check();
  await page.getByRole('textbox', { name: /^Brief/ }).fill('A calm clinic waiting room for a short recruitment clip (simulation).');
  await page.getByRole('button', { name: 'Create draft' }).click();
  await expect(page).toHaveURL(/\/marketing\/create\/[^/]+$/, { timeout: 15_000 });
  await expect(page.getByRole('radio', { name: 'Video', exact: true })).toBeChecked();
  await expect(page.getByRole('heading', { name: /Video/ })).toBeVisible();
});
