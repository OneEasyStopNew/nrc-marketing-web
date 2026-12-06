import { expect, test, type Page } from '@playwright/test';
import { infoTip, lightTheme, seen, signInAt } from './helpers';

/**
 * Image generation and the caption and image checks, in simulation mode
 * (fixtures from the local src/mocks/data.ts). The fake API makes a labelled
 * placeholder picture, never a real image. The seeded draft sim-cr-0001 is at
 * version 3 with a current PASS result.
 */

let pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await lightTheme(page);
});
test.afterEach(() => { expect(pageErrors, 'page errors').toEqual([]); });

const SEEDED = '/marketing/create/sim-cr-0001';
const brief = (page: Page) => page.getByRole('textbox', { name: /^Brief/ });
const generate = (page: Page) => page.getByRole('button', { name: /^Generate (image|again)$/ });
/** NRC-21: say whether the image shows text before generating; No keeps the default model. */
const noText = (page: Page) => page.getByRole('radio', { name: 'No text', exact: true }).check();

test('a new draft cannot be generated until its brief passes', async ({ page }) => {
  await signInAt(page, '/marketing/create', 'creator');
  await brief(page).fill('Placeholder brief for a generation test, long enough to be assessed by the placeholder rules.');
  await page.getByRole('button', { name: 'Create draft' }).click();
  await expect(page).toHaveURL(/\/marketing\/create\/[^/]+$/, { timeout: 15_000 });

  await expect(await infoTip(page, 'About generation')).toContainText('Validate the brief for this version before generating.');
  await expect(generate(page)).toBeDisabled();
});

test('a passed brief can be generated; the job survives a reload and the image can be checked', async ({ page }) => {
  await signInAt(page, SEEDED, 'creator');
  await expect(seen(page, 'Allowed', { exact: true })).toBeVisible();

  await noText(page);
  await generate(page).click();
  await expect(seen(page, /The image is being generated|Sending the brief|Waiting to start/).first()).toBeVisible();
  // Reload mid-job (tokens live in memory, so sign in again): the same job is followed, no second one is started.
  await page.reload();
  await page.locator('li button', { hasText: 'Marketing creator' }).click();
  await page.waitForURL((u) => u.pathname === SEEDED);
  await expect(seen(page, 'Image ready')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('img', { name: /^Generated image for the brief: .+ \(placeholder picture\)$/ })).toBeVisible();

  // One "Validate version" checks the brief, caption and the new image together (NRC-7); the image has its own tab.
  await page.getByRole('button', { name: 'Validate version 3' }).click();
  await expect(page).toHaveURL(/\/marketing\/validation\/sim-cr-0001\/checks\/[^/]+\/sim-run-/);
  await page.getByRole('group', { name: 'Checks of this version' }).getByText('Image', { exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Checked image' })).toBeVisible();
  // The simulation passes every image (nothing is inspected), so the steps after validation can be tried.
  await expect(seen(page, 'Passed the assessed checks').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('img', { name: /The visual that was checked/ })).toBeVisible();

  // Back on the draft, the checklist shows each result and links to them; passing the brief is still not approval.
  await page.getByRole('link', { name: 'Back to the draft' }).click();
  await expect(page).toHaveURL(new RegExp(`${SEEDED}$`));
  await expect(page.getByRole('region', { name: /^Checks for version/ }).getByText('Image', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'View results', exact: true })).toBeVisible();
  await expect(await infoTip(page, 'Validation and generation')).toContainText('Validation is an automated check, not an approval.');
});

test('a running generation can be stopped, and the page waits for the backend to confirm it', async ({ page }) => {
  await signInAt(page, SEEDED, 'creator');
  await expect(seen(page, 'Allowed', { exact: true })).toBeVisible();
  await noText(page);
  await generate(page).click();

  // Asks first: stopping may not give back credits already used.
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(seen(page, /Credits it has already used may not be returned/)).toBeVisible();
  await page.getByRole('button', { name: 'Stop generating' }).click();

  // Requested first, then confirmed by the backend; no image is saved and Generate is back.
  await expect(seen(page, 'Stop requested', { exact: true })).toBeVisible();
  await expect(seen(page, 'Stopped', { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(seen(page, /no image was saved/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0);
  await expect(generate(page)).toBeEnabled();
});

test('an edit turns generation off until the new version is validated', async ({ page }) => {
  await signInAt(page, SEEDED, 'creator');
  await noText(page);
  await expect(generate(page)).toBeEnabled();
  await brief(page).press('Control+End');
  await brief(page).pressSequentially(' More.');
  await expect(generate(page)).toBeDisabled();
  await expect(seen(page, 'Save your changes, then validate this version.').first()).toBeVisible();
});

/**
 * Jobs the fake API has made in this tab. Simulation replaces fetch inside the
 * page, so Playwright's network events never see API calls; the fake API's
 * stored jobs are the reliable count of what the backend would hold.
 */
const storedJobIds = (page: Page) =>
  page.evaluate(() => (JSON.parse(sessionStorage.getItem('nrc.sim.jobs') ?? '[]') as { job_id: string }[]).map((j) => j.job_id));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

test('a double click starts one job, with a UUID like the API issues', async ({ page }) => {
  await signInAt(page, SEEDED, 'creator');
  await noText(page);
  await expect(generate(page)).toBeEnabled();
  await generate(page).dblclick();
  await expect(seen(page, /The image is being generated|Sending the brief|Waiting to start/).first()).toBeVisible();
  const ids = await storedJobIds(page);
  expect(ids).toHaveLength(1);
  expect(ids[0]).toMatch(UUID);
});

test('a tampered job reference in this tab is ignored, and Generate stays available', async ({ page }) => {
  await signInAt(page, SEEDED, 'creator');
  await noText(page);
  await expect(generate(page)).toBeEnabled();
  // A job id that is not a UUID must never reach a request path.
  await page.evaluate(() => sessionStorage.setItem(
    Object.keys(sessionStorage).find((k) => k.startsWith('nrc.job.')) ?? 'nrc.job.x.sim-cr-0001',
    JSON.stringify({ job_id: '../../admin', version: 3 }),
  ));
  await page.reload();
  await page.locator('li button', { hasText: 'Marketing creator' }).click();
  await page.waitForURL((u) => u.pathname === SEEDED);
  await noText(page);
  await expect(generate(page)).toBeEnabled();
  expect(await storedJobIds(page)).toHaveLength(0);
});

test('the image step offers the models for each answer, never a locked list', async ({ page }) => {
  await signInAt(page, SEEDED, 'creator');
  // Starts at "No text" with that list's default model, so Generate is ready.
  await expect(page.getByRole('radio', { name: 'No text', exact: true })).toBeChecked();
  const model = page.getByRole('combobox', { name: /Image model/ });
  await expect(model).toContainText('Soul 2 (simulation) · default');
  await expect(model).toBeEnabled();
  await expect(generate(page)).toBeEnabled();
  await model.click();
  await expect(page.getByRole('option', { name: 'Soul 2 (simulation) · default' })).toBeVisible();
  await expect(page.getByRole('option', { name: 'Marketing Studio (simulation)' })).toBeVisible();
  await page.keyboard.press('Escape');

  // With words (asked in "Write the post"): the words save as a new version, which is validated before
  // the image is made. Then only models that write words are offered, still a list you can open.
  await page.getByRole('radio', { name: 'With words', exact: true }).check();
  await page.getByRole('textbox', { name: /^Text on the image/ }).fill('Living with high blood pressure?');
  await expect(page.getByRole('status').filter({ hasText: /^Saved · version \d+$/ })).toBeVisible({ timeout: 10_000 });
  await expect(model).toContainText('Ideogram (simulation)');
  await expect(model).toBeEnabled();
  await expect(generate(page)).toBeDisabled();
  await expect(seen(page, "Validate the brief and the image text first. The caption isn't needed to generate.")).toBeVisible();
  await page.getByRole('button', { name: /^Validate version \d+$/ }).click();
  await expect(seen(page, 'Validation finished').first()).toBeAttached({ timeout: 15_000 });
  await page.getByRole('link', { name: 'Back to the draft' }).click();
  // This draft already has an image, so the count sits in the step header, after the words.
  await expect(seen(page, /characters left$/)).toBeVisible();
  await expect(generate(page)).toBeEnabled({ timeout: 10_000 });
});
