import { expect, test, type Page } from '@playwright/test';
import { lightTheme, seen, signInAt } from './helpers';

/**
 * NRC-18 picture upload on Firoz's NRC-3 contract, in simulation: start, send
 * to the one-time address, complete, then follow the server's check until
 * READY or REJECTED. The fake API refuses any file named "sim-reject…".
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Upload media' });

async function openUpload(page: Page, fileName: string, mimeType = 'image/png') {
  await signInAt(page, '/marketing/media', 'creator');
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  // The file field follows the server's limits once they are read (the limits sit in its tooltip since 14 Dec 2026).
  await expect(dialog(page).locator('input[type=file]')).toHaveAttribute('accept', /image\/png/);
  await dialog(page).locator('input[type=file]').setInputFiles({ name: fileName, mimeType, buffer: Buffer.from('placeholder file bytes') });
  await dialog(page).getByRole('combobox', { name: /Study/ }).click();
  await page.getByRole('option', { name: /Study A/ }).click();
}

/** The tile is the clickable card; its "Open details" button only names it for screen readers. */
const openFile = (page: Page, name: string) => page.getByRole('button', { name: `${name}. Open details` }).locator('xpath=..').click();

const send = (page: Page) => dialog(page).getByRole('button', { name: 'Upload', exact: true }).click();

test('an upload is sent, checked by the server and then appears in the library', async ({ page }) => {
  await openUpload(page, 'sim-clinic-photo.png');
  await dialog(page).getByRole('radio', { name: 'No', exact: true }).check();
  await send(page);

  await expect(seen(page, 'Uploaded and checked')).toBeVisible({ timeout: 20_000 });
  await expect(dialog(page)).toHaveCount(0);
  await openFile(page, 'sim-clinic-photo.png');
  await expect(seen(page, 'No person declared')).toBeVisible();
  await expect(seen(page, /not a check of the release itself/)).toBeVisible();
});

test('a person in the picture needs a release reference, and the reference is shown on the file', async ({ page }) => {
  await openUpload(page, 'sim-team-photo.png');
  await dialog(page).getByRole('radio', { name: 'Yes', exact: true }).check();
  await send(page);
  await expect(seen(page, 'Give the reference of the signed release.')).toBeVisible();

  await dialog(page).getByRole('textbox', { name: /Release reference/ }).fill('SIM-RELEASE-0001');
  await dialog(page).getByRole('checkbox', { name: 'The release covers Facebook' }).check();
  await send(page);
  await expect(seen(page, 'Uploaded and checked')).toBeVisible({ timeout: 20_000 });

  await openFile(page, 'sim-team-photo.png');
  await expect(seen(page, 'Release recorded')).toBeVisible();
  await expect(seen(page, 'SIM-RELEASE-0001')).toBeVisible();
  await expect(seen(page, 'Facebook', { exact: true })).toBeVisible();
});

test('"Not sure" without a release is allowed but marked as blocking approval', async ({ page }) => {
  await openUpload(page, 'sim-crowd-photo.png');
  await dialog(page).getByRole('radio', { name: 'Not sure', exact: true }).check();
  await expect(seen(page, /cannot be approved or published/).first()).toBeVisible();
  await send(page);
  await expect(seen(page, 'Uploaded and checked')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'sim-crowd-photo.png. Open details' }).locator('xpath=..').getByText('Release missing')).toBeVisible();
});

test('a file the server refuses says why and stays listed under uploads in progress', async ({ page }) => {
  await openUpload(page, 'sim-reject-photo.png');
  await dialog(page).getByRole('radio', { name: 'No', exact: true }).check();
  await send(page);

  await expect(seen(page, 'The server refused the file').first()).toBeVisible({ timeout: 20_000 });
  await expect(seen(page, /The malware scan flagged this file/).first()).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();

  // A refused file is not in progress: it is listed under Uploads not added.
  const notAdded = page.getByRole('region', { name: 'Uploads not added' }).or(page.getByLabel('Uploads not added'));
  await expect(notAdded.getByText('sim-reject-photo.png')).toBeVisible();
  await expect(notAdded.getByText('Rejected', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'sim-reject-photo.png. Open details' })).toHaveCount(0);

  // The card is below the library, so a line under the header says a file was not added and links down to it (review of #65).
  const notice = page.getByRole('status', { name: 'Uploads' });
  await expect(notice).toContainText('not added');
  await notice.getByText('See uploads').click();
  await expect(page.getByLabel('Uploads not added', { exact: true }).first()).toBeInViewport();
});

test('an iPhone MOV is stopped before upload with the MP4 export advice', async ({ page }) => {
  await openUpload(page, 'sim-clip.mov', 'video/quicktime');
  await dialog(page).getByRole('radio', { name: 'No', exact: true }).check();
  await send(page);
  await expect(dialog(page).getByText('This video type is not accepted. Export it as an MP4 and upload that file.').first()).toBeVisible();
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${test.info().project.name}-mov-hint.png` });
});

test('a video is uploaded, found under Videos, and plays from its details with sound, on screen without scrolling', async ({ page }) => {
  await openUpload(page, 'sim-walkthrough.mp4', 'video/mp4');
  await dialog(page).getByRole('radio', { name: 'No', exact: true }).check();
  await send(page);
  await expect(seen(page, 'Uploaded and checked')).toBeVisible({ timeout: 20_000 });

  await page.getByRole('radio', { name: 'Videos' }).click();
  await expect(page.getByRole('button', { name: 'sim-walkthrough.mp4. Open details' })).toBeVisible();
  await expect(page.getByRole('button', { name: /\.png\. Open details$/ })).toHaveCount(0);

  await openFile(page, 'sim-walkthrough.mp4');
  const video = page.getByLabel('Video sim-walkthrough.mp4');
  await expect(video).toHaveJSProperty('muted', false);
  await expect(video).toHaveJSProperty('autoplay', false);
  await expect(video).toHaveJSProperty('controls', true);
  // The simulation keeps the uploaded file, so the player has the real video, not a picture.
  expect(await video.evaluate((v: HTMLVideoElement) => v.currentSrc.startsWith('blob:'))).toBe(true);
  // A 9:16 video is at most 420px tall (the image frame) and fully inside the window.
  const box = await video.boundingBox();
  expect(box?.height ?? Infinity).toBeLessThanOrEqual(421);
  await expect(video).toBeInViewport({ ratio: 1 });
  await expect(seen(page, '0:24').first()).toBeVisible();
});
