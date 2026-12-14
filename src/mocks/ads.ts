import type { Capability } from '@/api/session';
import type { Schemas } from '@/api/schemas.gen';
import type { DummyUser, MockAds, MockData } from './types';
import { mockServer, workspaceFor } from './server';
import { actsAlone } from './onePerson';

/**
 * Fake Meta ads for simulation mode, following the backend's NRC-52 and NRC-54 contract (API main,
 * 7 Dec 2026; docs/ads.md): runs are created PAUSED, a second person with approval:decide activates
 * and resumes them and approves budget changes, pause never needs If-Match, the emergency stop pauses
 * everything and lifting it resumes nothing. Money in runs and caps is in cents; the spend reports
 * use decimal strings. State starts from ADS in the local data.ts and changes in memory.
 */

interface AdsRequest {
  data: MockData;
  user: DummyUser;
  tenantId: string | null;
  ifMatch: string | null;
  idempotencyKey: string | null;
  params: Record<string, string>;
  query: URLSearchParams;
  body: unknown;
}
type Run = MockAds['runs'][number];

/**
 * A run as API #96 answers it: may_be_spending while the ad may deliver (ACTIVE, or UNKNOWN after an
 * activation or a stop Meta did not confirm or refused), and the step a person takes after a refused stop.
 */
const SPENDING_CODES = ['ACTIVATION_UNCONFIRMED', 'PAUSE_UNCONFIRMED', 'PAUSE_REFUSED'];
const out = (r: Run): Schemas['AdRunRead'] => ({
  ...r,
  may_be_spending: r.state === 'ACTIVE' || (r.state === 'UNKNOWN' && SPENDING_CODES.includes(r.state_code ?? '')),
  operator_action: r.state === 'UNKNOWN' && r.state_code === 'PAUSE_REFUSED' ? 'PAUSE_IN_ADS_MANAGER' : null,
});
type Controls = Schemas['AdControlsRead'];
type Settings = Omit<Schemas['StudyAdSettingsRead'], 'irb_number'> & { irb_number: string | null; apply_url?: string | null };
/** As ADS_APPLY_HOSTS on the API (NRC-63, PR #86): the only hosts an apply link may point to here. */
const SIM_APPLY_HOSTS = ['apply.example.org'];
/** null: an allowed https apply link; otherwise the refusal. */
function applyLinkProblem(url: string): Response | null {
  let u: URL;
  try { u = new URL(url); } catch { return problem(422, 'VALIDATION_FAILED', 'The apply page must be an https link.'); }
  if (u.protocol !== 'https:') return problem(422, 'VALIDATION_FAILED', 'The apply page must be an https link.');
  return SIM_APPLY_HOSTS.includes(u.hostname) ? null
    : problem(409, 'APPLY_LINK_NOT_ALLOWED', `Apply links may only point to ${SIM_APPLY_HOSTS.join(', ')}.`, { host: u.hostname });
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const problem = (status: number, code: string, message: string, details: unknown = null, retryable = false): Response =>
  json(status, { code, message, request_id: `sim-${crypto.randomUUID().slice(0, 8)}`, retryable, details });
const invalid = (field: string, message: string, extra: object = {}): Response => problem(422, 'AD_INPUT_INVALID', message, { field, ...extra });

/** Meta's top age: it means "65 and over", so an ad never sends it (API PR #109, NRC-53). */
const META_MIN_AGE = 18;
const META_MAX_AGE = 65;
const AGE_MESSAGES: Record<string, (e: Record<string, number | null>) => string> = {
  AGE_RANGE: (e) => `The age range must be within ${e.meta_min} to ${e.meta_max} (65 means 65 and over).`,
  STUDY_AGE_RANGE_MISSING: () => 'The study has no approved age range, so no age can be targeted.',
  AGE_RANGE_EMPTY: (e) => `The study's age range has no age that ads may target (${e.meta_min} to ${e.meta_max}).`,
  AGE_OUTSIDE_STUDY: (e) => `The ages must be within the study's range: ${e.allowed_min} to ${e.allowed_max}. An ad cannot send ${e.meta_max}, which Meta reads as ${e.meta_max} and over.`,
};
const ageRefusal = (rule: string, evidence: Record<string, number | null>): Response =>
  problem(409, 'AD_NOT_ALLOWED', AGE_MESSAGES[rule](evidence), { reason: 'AUDIENCE_NOT_ALLOWED', rule, evidence });

/** The study-range age check of API PR #109, in its order; null when the ages are allowed. */
function audienceAges(au: { age_min: number; age_max: number }, facts: { min_age?: number | null; max_age?: number | null } | undefined): Response | null {
  const meta = { meta_min: META_MIN_AGE, meta_max: META_MAX_AGE };
  if (!(META_MIN_AGE <= au.age_min && au.age_min <= au.age_max && au.age_max <= META_MAX_AGE)) {
    return ageRefusal('AGE_RANGE', { age_min: au.age_min, age_max: au.age_max, ...meta });
  }
  const studyMin = facts?.min_age ?? null;
  const studyMax = facts?.max_age ?? null;
  if (studyMin == null || studyMax == null) {
    return ageRefusal('STUDY_AGE_RANGE_MISSING', { age_min: au.age_min, age_max: au.age_max, study_min_age: studyMin, study_max_age: studyMax, ...meta });
  }
  const evidence = {
    age_min: au.age_min, age_max: au.age_max, study_min_age: studyMin, study_max_age: studyMax,
    allowed_min: Math.max(studyMin, META_MIN_AGE), allowed_max: Math.min(studyMax, META_MAX_AGE - 1), ...meta,
  };
  if (evidence.allowed_min > evidence.allowed_max) return ageRefusal('AGE_RANGE_EMPTY', evidence);
  if (au.age_min < evidence.allowed_min || au.age_max > evidence.allowed_max) return ageRefusal('AGE_OUTSIDE_STUDY', evidence);
  return null;
}

interface TenantAds { seed: MockAds; controls: Controls; runs: Run[]; events: Map<string, Schemas['AdRunEventRead'][]>; keys: Map<string, { payload: string; id: string }>; settings: Settings[]; syncedAt: Map<string, string> }
const state = new Map<string, TenantAds>();

function adsOf(req: AdsRequest): TenantAds | null {
  const t = req.tenantId ?? '';
  const seed = req.data.ADS?.[t];
  if (!seed) return null;
  if (!state.has(t)) {
    const s = structuredClone(seed);
    state.set(t, {
      seed: s,
      controls: { ads_mode: s.ads_mode, stopped: false, reason: null, changed_by: null, changed_at: null, pause_results: [] },
      runs: s.runs, events: new Map(s.runs.map((r) => [r.ad_run_id, [{ action: 'CREATED_PAUSED', actor: r.created_by, occurred_at: r.created_at, details: {} }]])),
      keys: new Map(), settings: s.study_settings, syncedAt: new Map(),
    });
  }
  return state.get(t)!;
}

const has = (req: AdsRequest, cap: Capability): boolean => !!(req.tenantId && req.user.grants[req.tenantId]?.capabilities.includes(cap));
const need = (req: AdsRequest, ...caps: Capability[]): Response | null =>
  caps.some((c) => has(req, c)) ? null : problem(403, 'FORBIDDEN', 'Your role does not allow this here.');
const off = (a: TenantAds): Response | null =>
  a.controls.ads_mode === 'off' ? problem(501, 'NOT_IMPLEMENTED', 'Ads are switched off in this environment.') : null;

/** If-Match: "<version>". Missing or malformed is 428; another version is 412. */
function versionCheck(req: AdsRequest, version: number): Response | null {
  const m = /^"(\d+)"$/.exec(req.ifMatch ?? '');
  if (!m) return problem(428, 'PRECONDITION_REQUIRED', 'Send If-Match with the version you saw.');
  return Number(m[1]) === version ? null : problem(412, 'VERSION_CONFLICT', 'Someone changed this first. Reload it.', { current_version: version });
}

const now = (): string => new Date().toISOString();
function log(a: TenantAds, r: Run, req: AdsRequest | null, action: Schemas['AdRunEventRead']['action'], details: Record<string, unknown> = {}) {
  const list = a.events.get(r.ad_run_id) ?? [];
  list.push({ action, actor: req?.user.user_id ?? null, occurred_at: now(), details });
  a.events.set(r.ad_run_id, list);
}
function touch(r: Run) { r.version += 1; r.updated_at = now(); }

const withRun = (req: AdsRequest, fn: (a: TenantAds, r: Run) => Response): Response => {
  const a = adsOf(req);
  const r = a?.runs.find((x) => x.ad_run_id === req.params.id);
  if (!a || !r) return problem(404, 'NOT_FOUND', 'This ad run does not exist or is not available to you.');
  return fn(a, r);
};

/** Activate and resume: a second person with approval:decide, If-Match, no stop, nothing in flight. */
function secondPerson(req: AdsRequest, a: TenantAds, r: Run, resume: boolean): Response {
  const denied = need(req, 'approval:decide') ?? off(a) ?? versionCheck(req, r.version);
  if (denied) return denied;
  if (r.created_by === req.user.user_id && !actsAlone(req)) return problem(403, 'SECOND_PERSON_REQUIRED', 'Someone other than the person who created this ad must activate it.');
  if (a.controls.stopped) return problem(409, 'ADS_STOPPED', 'The emergency stop is on. Lift it first.');
  if (mockServer.adAccountPayment === 'PAYMENT_FAILED') {
    return problem(409, 'AD_ACCOUNT_NOT_READY', 'Meta could not charge the payment method. Update it in Meta\'s billing settings.', {
      payment_state: 'PAYMENT_FAILED', billing_url: `https://business.facebook.com/billing_hub/payment_settings/?asset_id=${r.meta.ad_account_id}`,
    });
  }
  if (r.state !== 'PAUSED' || r.pending_operation || (resume ? !r.activated_at : !!r.activated_at)) {
    return problem(409, 'AD_RUN_STATE_CONFLICT', `This ad is ${r.state.toLowerCase()} and cannot be ${resume ? 'resumed' : 'activated'}.`, { state: r.state, pending_operation: r.pending_operation });
  }
  Object.assign(r, { state: 'ACTIVE', pause_reason: null, state_code: null, state_message: null, activated_by: req.user.user_id, activated_at: now() });
  touch(r);
  log(a, r, req, 'ACTIVATED', { campaign_id: r.meta.campaign_id });
  return json(200, out(r));
}

/** The spend seed with the asked-for window, days outside the seed shown as not synced. */
function spendOf(req: AdsRequest, a: TenantAds): Schemas['AdSpendSummaryRead'] | Response {
  const from = req.query.get('from_date') ?? '';
  const to = req.query.get('to_date') ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from) return problem(422, 'VALIDATION_FAILED', 'Send from_date and to_date (YYYY-MM-DD), to_date not before from_date.');
  if (!workspaceFor(req.tenantId ?? '', req.data.WORKSPACE).ad_accounts?.[req.params.id]) return problem(404, 'NOT_FOUND', 'This social set has no ad account.');
  const s = structuredClone(a.seed.spend.summary);
  const byDay = new Map(s.daily.map((d) => [d.date, d]));
  const days: typeof s.daily = [];
  for (let d = new Date(`${from}T00:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) {
    const day = d.toISOString().slice(0, 10);
    days.push(byDay.get(day) ?? { date: day, synced: false, metrics: null });
    if (days.length > 93) return problem(422, 'VALIDATION_FAILED', 'Ask for 93 days at most.');
  }
  const synced = a.syncedAt.get(req.params.id);
  return { ...s, social_set_id: req.params.id, window: { ...s.window, from_date: from, to_date: to }, daily: days,
    freshness: synced ? { ...s.freshness, last_synced_at: synced, last_attempt_at: synced, last_trigger: 'MANUAL' } : s.freshness };
}

export const ADS_ROUTES: Record<string, (req: AdsRequest) => Response> = {
  /* ---------- Ads mode and the emergency stop ---------- */
  'GET /ad-controls': (req) => {
    const a = adsOf(req);
    return need(req, 'creative:read') ?? (a ? json(200, a.controls) : problem(404, 'NOT_FOUND', 'No ads here.'));
  },
  'POST /ad-controls/stop': (req) => {
    const a = adsOf(req);
    if (!a) return problem(404, 'NOT_FOUND', 'No ads here.');
    const denied = need(req, 'publication:manage', 'approval:decide', 'membership:manage') ?? off(a);
    if (denied) return denied;
    const given = (req.body as { reason?: unknown } | null)?.reason;
    const reason = (typeof given === 'string' ? given : '').trim();
    if (!reason || reason.length > 500) return problem(422, 'VALIDATION_FAILED', 'Give a reason of 1 to 500 characters.', { fields: [{ loc: ['body', 'reason'], msg: 'Give a reason.', type: 'value_error' }] });
    const running = a.runs.filter((r) => r.state === 'ACTIVE');
    for (const r of running) {
      Object.assign(r, { state: 'PAUSED', pause_reason: 'EMERGENCY_STOP', state_code: 'EMERGENCY_STOP', state_message: 'Paused by the emergency stop.', paused_by: req.user.user_id, paused_at: now() });
      touch(r);
      log(a, r, req, 'EMERGENCY_STOP', { reason });
    }
    a.controls = { ...a.controls, stopped: true, reason, changed_by: req.user.user_id, changed_at: now(), pause_results: running.map((r) => ({ ad_run_id: r.ad_run_id, paused: true, error_code: null })) };
    return json(200, a.controls);
  },
  'POST /ad-controls/lift': (req) => {
    const a = adsOf(req);
    if (!a) return problem(404, 'NOT_FOUND', 'No ads here.');
    const denied = need(req, 'publication:manage', 'approval:decide', 'membership:manage');
    if (denied) return denied;
    a.controls = { ...a.controls, stopped: false, reason: null, changed_by: req.user.user_id, changed_at: now(), pause_results: [] };
    return json(200, a.controls);
  },

  /* ---------- Ad runs ---------- */
  'GET /ad-runs': (req) => {
    const a = adsOf(req);
    const denied = need(req, 'creative:read');
    if (denied || !a) return denied ?? json(200, { items: [], next_before: null });
    const limit = Math.min(100, Math.max(1, Number(req.query.get('limit') ?? 50) || 50));
    const st = req.query.get('state');
    const study = req.query.get('study_id');
    const before = req.query.get('before');
    const all = [...a.runs].sort((x, y) => y.created_at.localeCompare(x.created_at))
      .filter((r) => (!st || r.state === st) && (!study || r.study_id === study) && (!before || r.created_at < before));
    // Keyset paging on created_at, as the API does: next_before is the creation time of the last run shown.
    const items = all.slice(0, limit);
    return json(200, { items: items.map(out), next_before: all.length > limit ? items.at(-1)!.created_at : null });
  },
  'POST /ad-runs': (req) => {
    const a = adsOf(req);
    if (!a) return problem(404, 'NOT_FOUND', 'No ads here.');
    const denied = need(req, 'publication:manage') ?? off(a);
    if (denied) return denied;
    if (!req.idempotencyKey || !/^[A-Za-z0-9_-]{8,128}$/.test(req.idempotencyKey)) {
      return problem(422, 'VALIDATION_FAILED', 'Send an Idempotency-Key.', { fields: [{ loc: ['header', 'Idempotency-Key'], msg: 'Send an Idempotency-Key of 8 to 128 letters, digits, _ or -.', type: 'value_error' }] });
    }
    const payload = JSON.stringify(req.body);
    const seen = a.keys.get(req.idempotencyKey);
    if (seen) {
      return seen.payload === payload
        ? json(201, out(a.runs.find((r) => r.ad_run_id === seen.id)!), { 'Idempotent-Replayed': 'true' })
        : problem(409, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used with a different request.');
    }
    const b = (req.body ?? {}) as Partial<Schemas['AdRunCreate']>;
    const pub = mockServer.publications.get(req.tenantId ?? '')?.find((p) => p.pub.publication_id === b.publication_id)?.pub;
    if (!pub) return problem(404, 'NOT_FOUND', 'This publication does not exist or is not available to you.');
    if (pub.state !== 'PUBLISHED') return problem(409, 'AD_NOT_ALLOWED', 'Only a published post can run as an ad.', { reason: 'POST_NOT_PUBLISHED' });
    if (pub.channel !== 'facebook') return problem(409, 'AD_NOT_ALLOWED', 'Only Facebook posts can run as an ad.', { reason: 'AD_NOT_ALLOWED' });
    if (pub.simulated && a.controls.ads_mode === 'live') return problem(409, 'AD_NOT_ALLOWED', 'This post went to the publishing simulator, not to Facebook.', { reason: 'POST_SIMULATED' });
    const existing = a.runs.find((r) => r.publication_id === pub.publication_id);
    if (existing) return problem(409, 'AD_RUN_EXISTS', 'This post already runs as an ad.', { ad_run_id: existing.ad_run_id });
    if (a.controls.stopped) return problem(409, 'ADS_STOPPED', 'The emergency stop is on. Lift it first.');
    const au = b.audience;
    const site = au ? a.seed.site_presets[au.site_key] : undefined;
    if (!au || !site) return problem(409, 'AD_NOT_ALLOWED', `There is no study site "${au?.site_key ?? ''}" here. Ask an administrator for the site's key.`, { reason: 'AUDIENCE_NOT_ALLOWED' });
    if (au.radius_miles < 1 || au.radius_miles > 50) return invalid('audience.radius_miles', 'The radius is 1 to 50 miles.');
    const creative = mockServer.creatives(req.data.CREATIVES).get(pub.creative_id);
    const studyId = creative?.study_id ?? '';
    const ages = audienceAges(au, (req.data.STUDIES[req.tenantId ?? ''] ?? []).find((s) => s.study_id === studyId)?.facts);
    if (ages) return ages;
    const settings = a.settings.find((s) => s.study_id === studyId);
    if (!settings) return problem(409, 'AD_NOT_ALLOWED', 'This study has no monthly ad spend cap yet. An administrator sets it on the Ads page.', { reason: 'SPEND_CAP_MISSING' });
    const amount = Number(b.budget_amount);
    const days = Math.max(1, Math.ceil((Date.parse(b.end_at ?? '') - Date.parse(b.start_at ?? '')) / 86_400_000));
    if (b.budget_type === 'DAILY' && (amount < 500 || amount > 50_000)) return invalid('budget_amount', 'A daily budget is $5.00 to $500.00.', { min: 500, max: 50_000 });
    if (b.budget_type === 'LIFETIME' && (amount < 500 * days || amount > 500_000)) return invalid('budget_amount', `A total budget is $${5 * days}.00 to $5,000.00 for these days.`, { min: 500 * days, max: 500_000 });
    const committed = a.runs.filter((r) => r.study_id === studyId).reduce((sum, r) => sum + (r.budget_type === 'LIFETIME' ? r.budget_amount : Math.ceil(r.budget_amount * 1.25) * 8), 0);
    const requested = b.budget_type === 'LIFETIME' ? amount : Math.ceil(amount * 1.25) * (days + 1);
    if (committed + requested > settings.monthly_spend_cap) {
      return problem(409, 'SPEND_CAP_EXCEEDED', 'This ad would pass the study\'s monthly ad cap.', { month: now().slice(0, 7), cap: settings.monthly_spend_cap, committed, requested, currency: settings.currency });
    }
    const id = `sim-adrun-${crypto.randomUUID().slice(0, 8)}`;
    const at = now();
    // NRC-63 (PR #86): with the study's apply page the run is a link ad with a campaign code.
    const applyUrl = settings.apply_url ?? null;
    if (b.campaign_code && !applyUrl) return problem(422, 'AD_INPUT_INVALID', 'A campaign code needs an apply link.', { field: 'campaign_code' });
    const campaignCode = applyUrl ? (b.campaign_code ?? `nrc-${id.slice(-8)}`) : null;
    const run: Run = {
      ad_run_id: id, publication_id: pub.publication_id, study_id: studyId, approval_id: pub.approval_id, social_set_id: a.seed.social_set_id,
      state: 'PAUSED', state_code: null, state_message: null, pause_reason: null, pending_operation: null, pending_step: null, version: 1,
      objective: applyUrl ? 'OUTCOME_TRAFFIC' : 'OUTCOME_ENGAGEMENT', optimization_goal: applyUrl ? 'LINK_CLICKS' : 'POST_ENGAGEMENT',
      audience: { site_key: au.site_key, site_label: site, latitude: '0', longitude: '0', radius_miles: au.radius_miles, age_min: au.age_min, age_max: au.age_max },
      budget_type: b.budget_type ?? 'DAILY', budget_amount: amount, currency: settings.currency, start_at: b.start_at ?? at, end_at: b.end_at ?? at,
      apply_url: applyUrl, campaign_code: campaignCode, pending_budget: null,
      meta: { ad_account_id: 'sim-ad-account', campaign_id: `sim-camp-${id.slice(-4)}`, ad_set_id: `sim-adset-${id.slice(-4)}`, creative_id: `sim-adcr-${id.slice(-4)}`, ad_id: `sim-ad-${id.slice(-4)}`, object_story_id: `sim-story-${id.slice(-4)}` },
      simulated: a.controls.ads_mode === 'simulator', created_by: req.user.user_id, created_at: at, activated_by: null, activated_at: null, paused_by: null, paused_at: null, updated_at: at,
    };
    a.runs.unshift(run);
    a.keys.set(req.idempotencyKey, { payload, id });
    log(a, run, req, 'CREATE_REQUESTED', { budget_type: run.budget_type, budget_amount: run.budget_amount, site_key: au.site_key });
    log(a, run, req, 'CREATED_PAUSED', { ad_id: run.meta.ad_id });
    return json(201, out(run));
  },
  'GET /ad-runs/:id': (req) => need(req, 'creative:read') ?? withRun(req, (_a, r) => json(200, out(r), { ETag: `"${r.version}"` })),
  // NRC-63 (PR #86): the ad's figures. A run that never ran has none; after activation the simulation
  // reports two synced days (visibly round sample numbers, as Dinesh's example).
  'GET /ad-runs/:id/results': (req) => need(req, 'creative:read') ?? withRun(req, (_a, r) => {
    const ran = !!r.activated_at;
    return json(200, {
      ad_run_id: r.ad_run_id, publication_id: r.publication_id, apply_url: r.apply_url, campaign_code: r.campaign_code, currency: r.currency,
      spend: ran ? '10.35' : '0.00', impressions: ran ? 2200 : 0, clicks: ran ? 31 : 0, days_synced: ran ? 2 : 0,
      first_day: ran ? r.activated_at!.slice(0, 10) : null, last_day: ran ? now().slice(0, 10) : null,
      last_synced_at: ran ? now() : null, leads: null,
    });
  }),
  'GET /ad-runs/:id/events': (req) => need(req, 'creative:read') ?? withRun(req, (a, r) => json(200, { items: a.events.get(r.ad_run_id) ?? [] })),
  'POST /ad-runs/:id/activate': (req) => withRun(req, (a, r) => secondPerson(req, a, r, false)),
  'POST /ad-runs/:id/resume': (req) => withRun(req, (a, r) => secondPerson(req, a, r, true)),
  'POST /ad-runs/:id/pause': (req) => withRun(req, (a, r) => {
    const denied = need(req, 'publication:manage', 'approval:decide') ?? off(a);
    if (denied) return denied;
    // The API pauses whatever may deliver: a running ad, or an unknown one that ran, whose activation was not
    // confirmed, or whose stop Meta did not confirm or refused (API #96: once paused in Ads Manager, Pause again settles it).
    if (r.state === 'ACTIVE' || (r.state === 'UNKNOWN' && (r.activated_at || SPENDING_CODES.includes(r.state_code ?? '')))) {
      Object.assign(r, { state: 'PAUSED', state_code: null, state_message: null, pause_reason: 'MANUAL', pending_operation: null, pending_step: null, paused_by: req.user.user_id, paused_at: now() });
      touch(r);
      log(a, r, req, 'PAUSED', { campaign_id: r.meta.campaign_id });
    }
    return json(200, out(r));
  }),
  'POST /ad-runs/:id/retry': (req) => withRun(req, (a, r) => {
    const denied = need(req, 'publication:manage') ?? off(a) ?? versionCheck(req, r.version);
    if (denied) return denied;
    if (r.state !== 'FAILED') return problem(409, 'AD_RUN_STATE_CONFLICT', 'Only a failed ad is retried.', { state: r.state, pending_operation: r.pending_operation });
    Object.assign(r, { state: 'PAUSED', state_code: null, state_message: null, pending_step: null });
    touch(r);
    log(a, r, req, 'CREATED_PAUSED', {});
    return json(200, out(r));
  }),
  'POST /ad-runs/:id/reconcile': (req) => withRun(req, (a, r) => {
    const denied = need(req, 'publication:manage') ?? off(a);
    if (denied) return denied;
    if (r.state !== 'UNKNOWN') return problem(409, 'AD_RUN_STATE_CONFLICT', 'Only an ad whose outcome is not known is checked with Meta.', { state: r.state, pending_operation: r.pending_operation });
    // An unconfirmed pause is found paused; anything else as it was before the lost answer.
    const paused = r.state_code === 'PAUSE_UNCONFIRMED';
    Object.assign(r, { state: r.activated_at && !paused ? 'ACTIVE' : 'PAUSED', state_code: null, state_message: null, pending_operation: null, pending_step: null, ...(paused ? { pause_reason: 'MANUAL' } : {}) });
    touch(r);
    log(a, r, req, 'RECONCILED', {});
    return json(200, out(r));
  }),
  'POST /ad-runs/:id/budget-change': (req) => withRun(req, (a, r) => {
    const denied = need(req, 'publication:manage') ?? off(a) ?? versionCheck(req, r.version);
    if (denied) return denied;
    const amount = Number((req.body as { budget_amount?: unknown } | null)?.budget_amount);
    if (!Number.isInteger(amount) || amount < 500 || amount > (r.budget_type === 'DAILY' ? 50_000 : 500_000)) {
      return invalid('budget_amount', r.budget_type === 'DAILY' ? 'A daily budget is $5.00 to $500.00.' : 'A total budget is up to $5,000.00.');
    }
    if (r.pending_budget || r.pending_operation) return problem(409, 'AD_RUN_STATE_CONFLICT', 'A change to this ad is already waiting.', { state: r.state, pending_operation: r.pending_operation });
    r.pending_budget = { budget_amount: amount, requested_by: req.user.user_id, requested_at: now() };
    touch(r);
    log(a, r, req, 'BUDGET_CHANGE_REQUESTED', { budget_amount: amount });
    return json(200, out(r));
  }),
  'POST /ad-runs/:id/budget-change/approve': (req) => withRun(req, (a, r) => {
    const denied = need(req, 'approval:decide') ?? off(a) ?? versionCheck(req, r.version);
    if (denied) return denied;
    if (!r.pending_budget) return problem(409, 'AD_RUN_STATE_CONFLICT', 'No budget change is waiting.', { state: r.state, pending_operation: r.pending_operation });
    if (r.pending_budget.requested_by === req.user.user_id && !actsAlone(req)) return problem(403, 'SECOND_PERSON_REQUIRED', 'Someone other than who asked approves a budget change.');
    if (a.controls.stopped) return problem(409, 'ADS_STOPPED', 'The emergency stop is on. Lift it first.');
    r.budget_amount = r.pending_budget.budget_amount;
    r.pending_budget = null;
    touch(r);
    log(a, r, req, 'BUDGET_CHANGED', { budget_amount: r.budget_amount });
    return json(200, out(r));
  }),
  'POST /ad-runs/:id/budget-change/reject': (req) => withRun(req, (a, r) => {
    const denied = off(a) ?? versionCheck(req, r.version);
    if (denied) return denied;
    if (!r.pending_budget) return problem(409, 'AD_RUN_STATE_CONFLICT', 'No budget change is waiting.', { state: r.state, pending_operation: r.pending_operation });
    if (!has(req, 'approval:decide') && r.pending_budget.requested_by !== req.user.user_id) return problem(403, 'FORBIDDEN', 'Your role does not allow this here.');
    const dropped = r.pending_budget.budget_amount;
    r.pending_budget = null;
    touch(r);
    log(a, r, req, 'BUDGET_CHANGE_REJECTED', { budget_amount: dropped });
    return json(200, out(r));
  }),

  /* ---------- Study ad settings ---------- */
  'GET /studies/:id/ad-settings': (req) => {
    const a = adsOf(req);
    const s = a?.settings.find((x) => x.study_id === req.params.id);
    return need(req, 'creative:read') ?? (s ? json(200, s, { ETag: `"${s.version}"` }) : problem(404, 'NOT_FOUND', 'This study has no ad settings yet.'));
  },
  'PUT /studies/:id/ad-settings': (req) => {
    const a = adsOf(req);
    if (!a) return problem(404, 'NOT_FOUND', 'No ads here.');
    const denied = need(req, 'membership:manage');
    if (denied) return denied;
    const b = (req.body ?? {}) as { irb_number?: string | null; monthly_spend_cap?: number; currency?: string; apply_url?: string | null };
    const irb = typeof b.irb_number === 'string' && b.irb_number.trim() ? b.irb_number.trim() : null;
    if ((irb != null && !/^[A-Za-z0-9][A-Za-z0-9 ./_-]{1,63}$/.test(irb)) || !Number.isInteger(b.monthly_spend_cap) || b.monthly_spend_cap! < 100 || b.monthly_spend_cap! > 100_000_000 || !/^[A-Z]{3}$/.test(b.currency ?? '')) {
      return problem(422, 'VALIDATION_FAILED', 'Send a monthly cap of 100 to 100,000,000 cents and the currency; the IRB number is optional.');
    }
    const applyUrl = typeof b.apply_url === 'string' && b.apply_url.trim() ? b.apply_url.trim() : null;
    const linkRefused = applyUrl ? applyLinkProblem(applyUrl) : null;
    if (linkRefused) return linkRefused;
    const cur = a.settings.find((s) => s.study_id === req.params.id);
    if (cur) {
      const v = versionCheck(req, cur.version);
      if (v) return v;
    }
    const next: Settings = { study_id: req.params.id, irb_number: irb, monthly_spend_cap: b.monthly_spend_cap!, currency: b.currency!, apply_url: 'apply_url' in b ? applyUrl : (cur?.apply_url ?? null), version: (cur?.version ?? 0) + 1, updated_by: req.user.user_id, updated_at: now() };
    a.settings = [...a.settings.filter((s) => s.study_id !== req.params.id), next];
    return json(200, next, { ETag: `"${next.version}"` });
  },

  /* ---------- Ad spend (administrators) ---------- */
  'GET /social-sets/:id/ad-spend': (req) => {
    const a = adsOf(req);
    const denied = need(req, 'membership:manage');
    if (denied || !a) return denied ?? problem(404, 'NOT_FOUND', 'No ads here.');
    const s = spendOf(req, a);
    return s instanceof Response ? s : json(200, s);
  },
  'GET /social-sets/:id/ad-campaigns': (req) => {
    const a = adsOf(req);
    const denied = need(req, 'membership:manage');
    if (denied || !a) return denied ?? problem(404, 'NOT_FOUND', 'No ads here.');
    const s = spendOf(req, a);
    if (s instanceof Response) return s;
    const limit = Math.min(100, Math.max(1, Number(req.query.get('limit') ?? 50) || 50));
    const start = Number(req.query.get('cursor') ?? 0) || 0;
    const all = a.seed.spend.campaigns;
    return json(200, { window: s.window, freshness: s.freshness, items: all.slice(start, start + limit), next_cursor: start + limit < all.length ? String(start + limit) : null });
  },
  'GET /social-sets/:id/ad-campaigns/:campaignId/ads': (req) => {
    const a = adsOf(req);
    const denied = need(req, 'membership:manage');
    if (denied || !a) return denied ?? problem(404, 'NOT_FOUND', 'No ads here.');
    const s = spendOf(req, a);
    if (s instanceof Response) return s;
    if (!a.seed.spend.campaigns.some((c) => c.meta_campaign_id === req.params.campaignId)) return problem(404, 'NOT_FOUND', 'No such campaign on this ad account.');
    return json(200, { window: s.window, freshness: s.freshness, items: a.seed.spend.ads.filter((x) => x.meta_campaign_id === req.params.campaignId), next_cursor: null });
  },
  'POST /social-sets/:id/ad-spend/sync': (req) => {
    const a = adsOf(req);
    const denied = need(req, 'membership:manage');
    if (denied || !a) return denied ?? problem(404, 'NOT_FOUND', 'No ads here.');
    const last = a.syncedAt.get(req.params.id);
    if (last && Date.now() - Date.parse(last) < 5 * 60_000) {
      return problem(429, 'AD_SPEND_SYNC_TOO_SOON', 'This ad account was synced or asked for moments ago; try again later.', { retry_after_at: new Date(Date.parse(last) + 5 * 60_000).toISOString() }, true);
    }
    const at = now();
    a.syncedAt.set(req.params.id, at);
    return json(202, { requested_at: at, freshness: { ...a.seed.spend.summary.freshness, as_of: at, next_sync_after: at } });
  },
};
