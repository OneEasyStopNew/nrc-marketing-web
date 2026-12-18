import { expect, test, type Page } from '@playwright/test';
import { auditLayout, connectWith, seen, settle, signInAgain, signInAt, simTools } from './helpers';
import { IN_DEVELOPMENT_IN_SIM as IN_DEVELOPMENT } from './helpers';

/**
 * Layout and accessibility audit (axe WCAG 2.1 AA plus the design-system
 * rules in helpers.ts) of every built screen, light at three widths and dark
 * at desktop.
 */
/** Moves inside the app: sign-in drops the query string on purpose (src/auth/returnTo.ts). */
async function goTo(page: Page, path: string) {
  await page.evaluate((p) => { window.history.pushState({}, '', p); window.dispatchEvent(new PopStateEvent('popstate')); }, path);
}

const SCREENS: { name: string; open: (page: Page) => Promise<void> }[] = [
  { name: 'sign-in', open: async (page) => { await page.goto('/marketing'); await settle(page); } },
  { name: 'session-expired-link', open: async (page) => { await page.goto('/auth/callback?code=sim&state=x'); await settle(page); } },
  { name: 'choose-organisation', open: async (page) => { await page.goto('/marketing'); await page.locator('li button', { hasText: 'Policy reviewer' }).click(); await settle(page); } },
  { name: 'home', open: (page) => signInAt(page, '/marketing', 'admin') },
  { name: 'section', open: (page) => signInAt(page, '/marketing/rules', 'admin') },
  { name: 'create-new', open: (page) => signInAt(page, '/marketing/create', 'creator') },
  { name: 'create-draft', open: (page) => signInAt(page, '/marketing/create/sim-cr-0001', 'creator') },
  { name: 'create-generating', open: async (page) => {
    await signInAt(page, '/marketing/create/sim-cr-0001', 'creator');
    await page.getByRole('radio', { name: 'No text', exact: true }).check();
    await page.getByRole('button', { name: /^Generate (image|again)$/ }).click();
    await page.getByRole('progressbar', { name: 'Image generation progress' }).waitFor();
  } },
  { name: 'create-image-words', open: async (page) => {
    await signInAt(page, '/marketing/create/sim-cr-0001', 'creator');
    await page.getByRole('radio', { name: 'With words', exact: true }).check();
    await page.getByRole('textbox', { name: /^Text on the image/ }).fill('Join a research study near you');
    await page.getByRole('status').filter({ hasText: /^Saved · version \d+$/ }).waitFor({ timeout: 10_000 });
  } },
  { name: 'create-errors', open: async (page) => { await signInAt(page, '/marketing/create', 'creator'); await page.getByRole('button', { name: 'Create draft' }).click(); } },
  { name: 'create-no-studies', open: (page) => signInAt(page, '/marketing/create', 'creator-no-studies') },
  { name: 'check-new', open: async (page) => {
    await signInAt(page, '/marketing/create/check', 'creator');
    await page.getByRole('radio', { name: 'No', exact: true }).check();
    await page.locator('input[type=file]').first().setInputFiles({ name: 'banner.png', mimeType: 'image/png', buffer: Buffer.from('x') });
    await page.getByText('Ready', { exact: true }).first().waitFor();
  } },
  { name: 'check-results', open: async (page) => {
    await signInAt(page, '/marketing/create/check', 'creator');
    await page.getByRole('textbox', { name: /^Caption/ }).fill('Join our research study. Results guaranteed for adults.');
    await page.getByRole('radio', { name: 'No', exact: true }).check();
    await page.locator('input[type=file]').first().setInputFiles({ name: 'banner.png', mimeType: 'image/png', buffer: Buffer.from('x') });
    await page.getByText('Ready', { exact: true }).first().waitFor();
    await page.getByRole('button', { name: 'Save and check' }).click();
    await page.getByRole('list', { name: 'What keeps the post from being ready' }).waitFor({ timeout: 15_000 });
  } },
  { name: 'check-versions-compare', open: async (page) => {
    await signInAt(page, '/marketing/create/check', 'creator');
    await page.getByRole('textbox', { name: /^Caption/ }).fill('Join our research study. Results guaranteed for adults.');
    await page.getByRole('button', { name: 'Save and check' }).click();
    await page.getByRole('button', { name: 'Edit by hand' }).click({ timeout: 15_000 });
    await page.getByRole('textbox', { name: /^Caption/ }).fill('Join our research study for adults.');
    await page.getByRole('button', { name: 'Save as version 2' }).click();
    await page.getByRole('button', { name: 'Compare version 1 with version 2' }).click({ timeout: 15_000 });
    await page.getByRole('dialog').waitFor();
    await page.waitForTimeout(400); // let the dialog finish fading in before checking contrast
  } },
  { name: 'check-regenerate-off', open: async (page) => {
    await signInAt(page, '/marketing/create/check', 'creator');
    await page.getByRole('radio', { name: 'No', exact: true }).check();
    await page.locator('input[type=file]').first().setInputFiles({ name: 'banner.png', mimeType: 'image/png', buffer: Buffer.from('x') });
    await page.getByText('Ready', { exact: true }).first().waitFor();
    await page.getByRole('button', { name: 'Save and check' }).click();
    await page.getByRole('button', { name: 'Regenerate (paid)' }).click({ timeout: 15_000 });
    await page.getByRole('dialog').waitFor();
    await page.waitForTimeout(400); // let the dialog finish fading in before checking contrast
  } },
  { name: 'create-closed-draft', open: (page) => signInAt(page, '/marketing/create/sim-cr-0002', 'creator-closed') },
  { name: 'create-preview', open: (page) => signInAt(page, '/marketing/create/sim-cr-0001/preview', 'creator') },
  // One older version, read only, as the media library opens it (8 Dec 2026): save version 4, open version 3.
  { name: 'create-version', open: async (page) => {
    await signInAt(page, '/marketing/create/sim-cr-0001', 'creator');
    await page.getByRole('textbox', { name: /^Brief/ }).fill('A possible new option for adults, explained by the study team.');
    await page.getByRole('status').filter({ hasText: 'Saved · version 4' }).waitFor({ timeout: 10_000 });
    await signInAt(page, '/marketing/create/sim-cr-0001/versions/3', 'creator');
    await page.getByRole('img', { name: 'Image made for version 3' }).waitFor();
  } },
  { name: 'create-versions-compare', open: async (page) => {
    await signInAt(page, '/marketing/create/sim-cr-0001', 'creator');
    await page.getByRole('button', { name: /^Versions\b/ }).click();
    await page.getByRole('button', { name: 'Compare version 3 with the text now' }).click();
    await page.getByRole('dialog').waitFor();
    await page.waitForTimeout(400); // let the dialog finish fading in before checking contrast
  } },
  { name: 'validation-start', open: (page) => signInAt(page, '/marketing/validation', 'creator') },
  { name: 'validation-panel', open: async (page) => {
    await signInAt(page, '/marketing/validation', 'creator');
    await page.getByRole('row').filter({ hasText: 'Placeholder caption 4 (simulation).' }).click();
    await page.locator('[data-tour="version-history"]').getByText('Claims a benefit').waitFor();
  } },
  { name: 'validation-version-panel', open: async (page) => {
    await signInAt(page, '/marketing/validation', 'creator');
    await page.getByRole('row').filter({ hasText: 'Placeholder caption 4 (simulation).' }).click();
    await page.locator('[data-tour="version-history"]').getByText('Draft created').click();
    await page.getByRole('dialog', { name: 'Version 1' }).getByRole('heading', { name: '1 finding' }).waitFor();
    await page.waitForTimeout(400); // let the panel finish sliding in before checking contrast
  } },
  { name: 'validation-pass', open: (page) => signInAt(page, '/marketing/validation/sim-cr-0001/sim-run-0003', 'creator') },
  { name: 'validation-fail', open: async (page) => {
    await signInAt(page, '/marketing/create/sim-cr-0001', 'creator');
    await page.getByRole('textbox', { name: /^Brief/ }).fill('A guaranteed cure for everyone who joins the study, and you get paid.');
    await page.getByRole('button', { name: 'Validate version 4' }).click();
    await seen(page, 'Finished', { exact: true }).waitFor({ timeout: 15_000 });
    await settle(page);
  } },
  { name: 'home-creator', open: (page) => signInAt(page, '/marketing', 'creator') },
  { name: 'home-publisher', open: (page) => signInAt(page, '/marketing', 'publisher') },
  { name: 'media', open: (page) => signInAt(page, '/marketing/media', 'creator') },
  { name: 'media-upload', open: async (page) => {
    await signInAt(page, '/marketing/media', 'creator');
    await page.getByRole('button', { name: 'Upload' }).click();
    await page.getByRole('dialog').waitFor();
    await page.waitForTimeout(400);
  } },
  { name: 'approvals', open: async (page) => {
    await signInAt(page, '/marketing/approvals', 'reviewer');
    await page.locator('li button', { hasText: 'NRC (simulation)' }).click();
    await settle(page);
  } },
  // Demo 2 (NRC-12, NRC-49): pages opened from a post link, on the real contracts.
  { name: 'post-review', open: (page) => signInAt(page, '/marketing/approvals/post/sim-cr-0001', 'reviewer') },
  { name: 'post-review-unclear-words', open: async (page) => {
    // A draft whose image check read some words with low OCR confidence (Dinesh's PR 70).
    await simTools(page);
    await signInAt(page, '/marketing/create', 'creator');
    await page.getByRole('textbox', { name: /^Brief/ }).fill('A calm clinic waiting room where a nurse welcomes an adult visitor, for a research study post.');
    await page.getByRole('textbox', { name: /^Caption/ }).fill('Thinking about joining a research study? Talk to the study team to learn more.');
    await page.getByRole('button', { name: 'Create draft' }).click();
    await page.waitForURL(/\/marketing\/create\/[^/]+$/, { timeout: 15_000 });
    const id = new URL(page.url()).pathname.split('/').pop()!;
    const validate = async () => {
      await page.getByRole('button', { name: /^Validate version \d+$/ }).click();
      await seen(page, 'Validation finished').first().waitFor({ state: 'attached', timeout: 20_000 });
      await page.getByRole('link', { name: 'Back to the draft' }).click();
      await page.waitForURL(/\/marketing\/create\/[^/]+$/);
    };
    await validate();
    await page.getByRole('button', { name: 'Generate image' }).click();
    await seen(page, 'Image ready').first().waitFor({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Make the next image check find unclear words' }).click();
    await validate();
    await signInAt(page, `/marketing/approvals/post/${id}`, 'reviewer');
    const org = page.locator('li button', { hasText: 'NRC (simulation)' });
    if (await org.count()) await org.click();
    await page.getByRole('combobox', { name: /Channel account/ }).click();
    await page.getByRole('option').first().click();
    await page.getByRole('region', { name: 'Parts of the image to look at' }).waitFor();
    await page.waitForTimeout(400);
  } },
  { name: 'validation-image-regions', open: async (page) => {
    // An image check that points to two areas: numbered boxes over the picture (9 Dec 2026).
    await simTools(page);
    await signInAt(page, '/marketing/create/sim-cr-0001', 'creator');
    await page.getByRole('button', { name: 'Make the next image check mark areas on the image' }).click();
    await page.getByRole('button', { name: /^Validate version \d+$/ }).click();
    await page.waitForURL(/\/marketing\/validation\/sim-cr-0001\/checks\/[^/]+\/sim-run-/);
    await page.getByRole('group', { name: 'Checks of this version' }).getByText('Image', { exact: true }).click();
    await page.getByRole('img', { name: /with 2 marked areas listed below$/ }).waitFor({ timeout: 15_000 });
    await page.waitForTimeout(400);
  } },
  { name: 'publish-post', open: (page) => signInAt(page, '/marketing/publications/publish/sim-cr-0003', 'publisher') },
  { name: 'publish-expired', open: (page) => signInAt(page, '/marketing/publications/publish/sim-cr-0005', 'admin') },
  { name: 'publication-blocked', open: (page) => signInAt(page, '/marketing/publications/item/sim-pub-n-blocked', 'publisher') },
  { name: 'publication-unknown', open: (page) => signInAt(page, '/marketing/publications/item/sim-pub-n-unknown', 'publisher') },
  { name: 'publications', open: (page) => signInAt(page, '/marketing/publications', 'publisher') },
  { name: 'publications-planner', open: (page) => signInAt(page, '/marketing/publications/planner', 'publisher') },
  // The schedule dialog is on the publishing planner, not reachable while the planner is in development.
  ...(IN_DEVELOPMENT.publishingPlanner ? [] : [{ name: 'publications-schedule', open: async (page: Page) => {
    await signInAt(page, '/marketing/publications/planner', 'publisher');
    await page.getByRole('button', { name: 'Schedule a post' }).click();
    await page.getByRole('dialog').waitFor();
    await page.waitForTimeout(400);
  } }]),
  { name: 'accounts', open: (page) => signInAt(page, '/marketing/integrations', 'admin') },
  { name: 'accounts-capabilities', open: async (page) => {
    await signInAt(page, '/marketing/integrations', 'admin');
    await page.getByRole('button', { name: /^What .* can publish$/ }).first().click();
    await page.getByRole('dialog').getByText('Availability').waitFor();
    await page.waitForTimeout(400);
  } },
  { name: 'accounts-pick', open: async (page) => {
    await signInAt(page, '/marketing/integrations', 'admin');
    await connectWith(page, 'Facebook Page or Instagram account');
    await signInAgain(page, 'admin');
    await page.getByRole('dialog', { name: 'Choose the accounts to connect' }).waitFor();
    await page.waitForTimeout(400);
  } },
  { name: 'social-sets', open: async (page) => {
    await signInAt(page, '/marketing/social-sets', 'admin');
    await page.getByRole('row').filter({ hasText: 'NRC US (simulation)' }).first().waitFor();
  } },
  { name: 'social-set-open', open: async (page) => {
    await signInAt(page, '/marketing/social-sets', 'admin');
    await page.getByRole('row').filter({ hasText: 'NRC US (simulation)' }).first().click();
    await page.getByRole('dialog', { name: 'NRC US (simulation)' }).getByRole('button', { name: /^Take .+ out of this set$/ }).first().waitFor();
    await page.waitForTimeout(400);
  } },
  { name: 'access-group-open', open: async (page) => {
    await signInAt(page, '/marketing/social-sets', 'admin');
    await page.getByRole('tab', { name: 'Access groups' }).click();
    // Wait for the groups list, so Open is a group's and not a set's still on screen.
    await page.getByRole('button', { name: 'New access group' }).waitFor();
    // Not /^Open /: on a phone that also matches the top bar's "Open navigation" button.
    await page.getByRole('row').filter({ hasText: 'Publishers (simulation)' }).first().click();
    await page.getByRole('dialog', { name: 'Publishers (simulation)' }).getByRole('heading', { name: 'Social sets this group may use' }).waitFor();
    await page.waitForTimeout(400);
  } },
  { name: 'social-history', open: async (page) => {
    await signInAt(page, '/marketing/social-sets', 'admin');
    await page.getByRole('tab', { name: 'History' }).click();
    await page.getByRole('combobox', { name: 'Access group' }).waitFor();
    await page.waitForTimeout(400);
  } },
  { name: 'studies', open: async (page) => {
    await signInAt(page, '/marketing/studies', 'admin');
    await page.getByRole('row').filter({ hasText: 'Study A (simulation)' }).first().waitFor();
    await page.waitForTimeout(400);
  } },
  { name: 'study-detail', open: async (page) => {
    await signInAt(page, '/marketing/studies', 'admin');
    await page.getByRole('row').filter({ hasText: 'Study A (simulation)' }).first().click();
    await page.getByRole('heading', { name: 'Versions of the facts' }).waitFor();
    await page.locator('[data-tour="study-snapshots"] tbody tr').first().waitFor();
    await page.waitForTimeout(400);
  } },
  { name: 'study-add', open: async (page) => {
    await signInAt(page, '/marketing/studies', 'admin');
    await page.getByRole('button', { name: 'Add study' }).click();
    await page.getByRole('dialog', { name: 'Add study' }).getByRole('button', { name: 'Add study' }).click();
    await page.getByText(/^Fix \d+ fields$/).waitFor();
    await page.waitForTimeout(400);
  } },
  { name: 'study-edit', open: async (page) => {
    await signInAt(page, '/marketing/studies', 'admin');
    await page.getByRole('row').filter({ hasText: 'Study A (simulation)' }).first().click();
    await page.getByRole('dialog', { name: 'Study A (simulation)' }).getByRole('button', { name: 'Edit' }).click();
    await page.getByText(/^Saving makes version/).first().waitFor();
    await page.waitForTimeout(400);
  } },
  { name: 'study-import-check', open: async (page) => {
    await signInAt(page, '/marketing/studies', 'admin');
    await page.getByRole('button', { name: 'Import CSV' }).click();
    const d = page.getByRole('dialog', { name: 'Import studies from CSV' });
    const csv = ['external_ref,title,recruitment_status,condition,eligibility_summary,sites,approved_claims',
      'sim-imp-1,Study Imp One (simulation),recruiting,Placeholder condition,Placeholder eligibility,sim-site-1,claim-1: Placeholder claim',
      'sim-imp-2,Study Imp Two (simulation),recruiting,Placeholder condition,Placeholder eligibility,sim-site-2,'].join('\n');
    await d.locator('input[type=file]').setInputFiles({ name: 'sim-studies.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await d.getByRole('textbox', { name: /^Approved by/ }).fill('approver@example.test');
    await d.getByRole('button', { name: 'Check file' }).click();
    // Missing claims or disclosures make an internal draft now, not a refused row.
    await d.getByText('2 internal drafts').first().waitFor();
    await page.waitForTimeout(400);
  } },
  { name: 'network-support', open: async (page) => {
    await signInAt(page, '/marketing/integrations', 'admin');
    await page.getByRole('button', { name: 'What each network supports' }).click();
    await page.getByRole('dialog', { name: 'What each network supports' }).getByText('Marketing publishes', { exact: true }).first().waitFor();
    await page.waitForTimeout(400);
  } },
  { name: 'accounts-connect-menu', open: async (page) => {
    await signInAt(page, '/marketing/integrations', 'admin');
    await page.getByRole('button', { name: 'Connect an account' }).click();
    await page.getByRole('menuitem', { name: /^YouTube channel/ }).waitFor();
    await page.waitForTimeout(400);
  } },
  { name: 'accounts-pick-linkedin', open: async (page) => {
    await signInAt(page, '/marketing/integrations', 'admin');
    await connectWith(page, 'LinkedIn Page');
    await signInAgain(page, 'admin');
    await page.getByRole('dialog', { name: 'Choose the LinkedIn Pages to connect' }).waitFor();
    await page.waitForTimeout(400);
  } },
  { name: 'accounts-confirm-tiktok', open: async (page) => {
    await signInAt(page, '/marketing/integrations', 'admin');
    await connectWith(page, 'TikTok account');
    await signInAgain(page, 'admin');
    await page.getByRole('dialog', { name: 'Connect this TikTok account?' }).waitFor();
    await page.waitForTimeout(400);
  } },
  { name: 'publications-calendar', open: async (page) => {
    await signInAt(page, '/marketing/publications/planner', 'publisher');
    await page.getByRole('tab', { name: /Calendar/ }).click();
    await page.getByRole('list', { name: /^Days of / }).waitFor();
    await page.getByRole('complementary', { name: 'Chosen day' }).getByText(/posts? · times in each post's own zone$/).waitFor();
  } },
  { name: 'publications-calendar-week', open: async (page) => {
    await signInAt(page, '/marketing/publications/planner', 'publisher');
    await page.getByRole('tab', { name: /Calendar/ }).click();
    await page.getByRole('radio', { name: 'Week' }).click();
    await page.getByRole('group', { name: /^\w+day, \w{3} \d+$/ }).first().waitFor();
  } },
  { name: 'publications-schedule-chosen', open: async (page) => {
    await signInAt(page, '/marketing/publications/planner', 'publisher');
    await page.getByRole('button', { name: 'Schedule a post' }).click();
    const box = page.getByRole('dialog').getByRole('combobox', { name: /Approved post/ });
    await box.click();
    await box.fill('sim-cr-0003');
    // The option reads the post's brief, not its id.
    await page.getByRole('option', { name: /^Placeholder brief: hands holding a clipboard/ }).first().click();
    await page.waitForTimeout(400);
  } },
  { name: 'team', open: (page) => signInAt(page, '/marketing/team', 'admin') },
  { name: 'usage', open: (page) => signInAt(page, '/marketing/usage', 'admin') },
  { name: 'rulebooks', open: (page) => signInAt(page, '/marketing/rules/rulebooks', 'policy-admin') },
  { name: 'rulebook-draft', open: (page) => signInAt(page, '/marketing/rules/rulebooks/00000000-0000-4000-8000-00000000c004', 'policy-admin') },
  { name: 'rulebook-add-rule', open: async (page) => {
    await signInAt(page, '/marketing/rules/rulebooks/00000000-0000-4000-8000-00000000c004', 'policy-admin');
    await page.getByRole('button', { name: 'Add a rule' }).click();
    await page.getByRole('dialog').waitFor();
  } },
  { name: 'rulebook-retire-confirm', open: async (page) => {
    await signInAt(page, '/marketing/rules/rulebooks/00000000-0000-4000-8000-00000000c002', 'policy-admin');
    await page.getByLabel('Status actions', { exact: true }).getByRole('button', { name: 'Retire' }).click();
    await page.getByRole('dialog').waitFor();
  } },
  { name: 'policy-files', open: (page) => signInAt(page, '/marketing/rules/sources', 'policy-admin') },
  { name: 'policy-file', open: (page) => signInAt(page, '/marketing/rules/sources/00000000-0000-4000-8000-00000000d001', 'policy-admin') },
  { name: 'ads', open: (page) => signInAt(page, '/marketing/ads', 'admin') },
  { name: 'ad-accounts', open: (page) => signInAt(page, '/marketing/ads/accounts', 'admin') },
  { name: 'ads-choose-ad-account', open: async (page) => {
    await signInAt(page, '/marketing/ads/accounts', 'admin');
    await page.getByLabel('Ad account', { exact: true }).getByRole('button', { name: 'Connect ad account' }).click();
    await signInAgain(page, 'admin');
    await page.getByRole('dialog', { name: 'Choose the ad account' }).waitFor();
    await page.waitForTimeout(400); // let the dialog finish fading in before checking contrast
  } },
  { name: 'ads-run-as-ad', open: async (page) => {
    await signInAt(page, '/marketing/ads/new', 'admin');
    await page.getByRole('row').filter({ hasText: 'Can run as an ad' }).first().getByRole('button', { name: 'Choose' }).click();
    await page.getByText('2. Audience, budget and dates').waitFor();
  } },
  { name: 'ads-run', open: (page) => signInAt(page, '/marketing/ads/runs/sim-adrun-0001', 'admin') },
  { name: 'ads-emergency-stop', open: async (page) => {
    await signInAt(page, '/marketing/ads', 'admin');
    await page.getByRole('button', { name: 'Emergency stop' }).click();
    await page.getByRole('dialog', { name: 'Stop every ad now?' }).waitFor();
    await page.waitForTimeout(400); // let the dialog finish fading in before checking contrast
  } },
  { name: 'dashboards-generation', open: async (page) => {
    await signInAt(page, '/marketing/insights', 'admin');
    await page.getByText('Jobs by model').waitFor();
  } },
  { name: 'dashboards-validation', open: async (page) => {
    await signInAt(page, '/marketing/insights', 'admin');
    await goTo(page, '/marketing/insights?view=validation');
    await page.getByText('Rules with the most problems').waitFor();
  } },
  { name: 'dashboards-social', open: async (page) => {
    await signInAt(page, '/marketing/insights', 'admin');
    await goTo(page, '/marketing/insights?view=social');
    await page.getByRole('heading', { name: 'What each network reports' }).waitFor();
  } },
  { name: 'dashboards-export-choose', open: async (page) => {
    await signInAt(page, '/marketing/insights', 'admin');
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await page.getByRole('dialog', { name: 'Export dashboards' }).waitFor();
    await page.waitForTimeout(400); // let the dialog finish fading in before checking contrast
  } },
  { name: 'dashboards-export-ready', open: async (page) => {
    await signInAt(page, '/marketing/insights', 'admin');
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await page.getByRole('button', { name: 'Start export' }).click();
    await page.getByRole('dialog', { name: 'Export dashboards' }).getByText('Ready', { exact: true }).waitFor({ timeout: 20_000 });
    await page.waitForTimeout(400);
  } },
  { name: 'usage-snapshot', open: async (page) => {
    await signInAt(page, '/marketing/usage', 'reviewer');
    await page.locator('li button', { hasText: 'Partner company (simulation)' }).click();
    await page.getByText('This balance is not current').first().waitFor();
  } },
  { name: 'rules-active-policy', open: (page) => signInAt(page, '/marketing/rules', 'creator') },
  { name: 'rule-detail', open: async (page) => {
    await signInAt(page, '/marketing/rules', 'creator');
    await page.getByRole('button', { name: 'Details of SIM-FACTS-1' }).click();
    await page.getByRole('dialog').getByRole('heading', { name: 'Sources' }).waitFor();
    await page.waitForTimeout(400);
  } },
  { name: 'rules-setup-required', open: (page) => signInAt(page, '/marketing/rules', 'creator-no-studies') },
  { name: 'no-permission', open: (page) => signInAt(page, '/marketing/approvals', 'creator') },
  { name: 'not-found', open: (page) => signInAt(page, '/marketing/nope', 'creator') },
  { name: 'blocked', open: (page) => signInAt(page, '/marketing', 'disabled') },
];

for (const theme of ['light', 'dark'] as const) {
  test.describe(`layout · ${theme}`, () => {
    for (const s of SCREENS) {
      test(s.name, async ({ page }, testInfo) => {
        test.skip(theme === 'dark' && testInfo.project.name !== 'desktop', 'dark mode is checked at desktop width');
        await page.addInitScript((t) => { try { localStorage.setItem('theme', t); } catch { /* opaque-origin frame */ } }, theme);
        await s.open(page);
        const r = await auditLayout(page, testInfo, `${s.name}-${theme}`);
        expect(r.issues, `${s.name} layout issues`).toEqual([]);
      });
    }
  });
}
