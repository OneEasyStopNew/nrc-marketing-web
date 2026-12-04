import type { Capability } from '@/api/session';
import { CAMPAIGN_SORTS, type AdAccount, type CampaignDraft, type ChangeKind, type Budget, type Violation } from '@/api/ads';
import type { DummyUser, MockAds, MockCampaign, MockData } from './types';

/**
 * Fake Meta ads endpoints for simulation mode (NRC-55; proposed contract in
 * api/ads.ts). State starts from ADS in the local data.ts and changes in
 * memory, so activating, pausing and the emergency stop can be tried.
 */

interface AdsRequest {
  data: MockData;
  user: DummyUser;
  tenantId: string | null;
  idempotencyKey: string | null;
  params: Record<string, string>;
  query: URLSearchParams;
  body: unknown;
}

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const problem = (status: number, code: string, message: string, details?: unknown): Response =>
  json(status, { code, message, request_id: `sim-${crypto.randomUUID().slice(0, 8)}`, retryable: false, details });

const state = new Map<string, MockAds>();
const created = new Map<string, string>();

function adsOf(req: AdsRequest): MockAds | null {
  const t = req.tenantId ?? '';
  if (!state.has(t)) {
    const seed = req.data.ADS?.[t];
    if (!seed) return null;
    state.set(t, structuredClone(seed));
  }
  return state.get(t) ?? null;
}

function needCap(req: AdsRequest, cap: Capability): Response | null {
  const grant = req.tenantId ? req.user.grants[req.tenantId] : undefined;
  return grant?.capabilities.includes(cap) ? null : problem(403, 'FORBIDDEN', 'Your role does not allow this here.');
}

const NOT_CONNECTED: AdAccount = {
  state: 'NOT_CONNECTED', ad_account_id: null, name: null, currency: null, timezone: null, meta_status: null, disable_reason: null,
  spend_cap: null, amount_spent: null, permissions: [], recent_rejections: [], emergency_stop: null, checked_at: new Date().toISOString(),
};

const read = (c: MockCampaign, user: DummyUser) => {
  const { pending_change: p, ...rest } = c;
  return { ...rest, pending_change: p ? { ...omitId(p), is_own: p.requested_by_id === user.user_id } : null };
};
const omitId = ({ requested_by_id: _id, ...p }: NonNullable<MockCampaign['pending_change']>) => p;

const audit = (c: MockCampaign, user: DummyUser, action: string) => {
  const at = new Date().toISOString();
  c.audit.unshift({ at, actor: user.display_name, action });
  c.updated_at = at;
};

/* ---------- NRC-53 rules, simulated ---------- */

const PAYMENT = /\$\s?\d|\bget paid\b|\bearn\b|\bcash\b|\bpaid study\b/i;
const HEALTH_ATTRIBUTE = /\bdo you (have|suffer)\b|\bare you (diabetic|depressed|suffering)\b|\byour (diabetes|depression|condition)\b/i;

function checkDraft(ads: MockAds, d: CampaignDraft): Violation[] {
  const v: Violation[] = [];
  const post = ads.eligible_posts.find((p) => p.publication_id === d.publication_id);
  if (!post) return [{ rule_id: 'ADS-POST', rule_title: 'Only approved, published posts', field: 'copy', message: 'This post is not published and approved, so it cannot run as an ad.', evidence: d.publication_id, source: null }];
  if (!post.irb_number) {
    v.push({ rule_id: 'ADS-IRB', rule_title: 'IRB number required', field: 'study', message: 'The study has no IRB approval number. Add it to the study before running ads.', evidence: `${post.study_title}: no IRB number`, source: 'Sim ads policy (simulation) §1' });
  }
  if (d.age_min < 18) {
    v.push({ rule_id: 'ADS-AGE-ADULT', rule_title: 'Adults only', field: 'audience', message: 'Ads may only reach people aged 18 or over.', evidence: `Youngest age chosen: ${d.age_min}`, source: 'Sim ads policy (simulation) §2' });
  }
  const lo = post.study_min_age; const hi = post.study_max_age;
  if ((lo != null && d.age_min < lo) || (hi != null && d.age_max > hi)) {
    v.push({ rule_id: 'ADS-AGE-STUDY', rule_title: 'Age inside the study range', field: 'audience', message: `The audience must stay inside the study's approved ages (${lo ?? 'any'}–${hi ?? 'any'}).`, evidence: `Chosen: ${d.age_min}–${d.age_max}`, source: 'Study facts' });
  }
  if (d.age_min > d.age_max) {
    v.push({ rule_id: 'ADS-AGE-ORDER', rule_title: 'Valid age range', field: 'audience', message: 'The youngest age is above the oldest age.', evidence: `${d.age_min}–${d.age_max}`, source: null });
  }
  const pay = PAYMENT.exec(post.caption);
  if (pay) {
    v.push({ rule_id: 'ADS-PAYMENT', rule_title: 'No emphasis on payment', field: 'copy', message: 'Recruitment ads must not put payment first (FDA recruitment guidance). Change the post and approve it again.', evidence: pay[0], source: 'Sim ads policy (simulation) §4' });
  }
  const health = HEALTH_ATTRIBUTE.exec(post.caption);
  if (health) {
    v.push({ rule_id: 'ADS-PERSONAL-ATTRIBUTE', rule_title: 'No implied health condition', field: 'copy', message: 'Ad text must not suggest it knows the reader has a health condition (Meta personal attributes policy).', evidence: health[0], source: 'Meta advertising standards' });
  }
  if (d.end_date && d.end_date < d.start_date) {
    v.push({ rule_id: 'ADS-DATES', rule_title: 'End after start', field: 'dates', message: 'The end date is before the start date.', evidence: `${d.start_date} to ${d.end_date}`, source: null });
  }
  const cap = ads.monthly_caps[post.study_id];
  if (cap && d.budget.type === 'LIFETIME' && Number(d.budget.amount) > Number(cap)) {
    v.push({ rule_id: 'ADS-CAP', rule_title: 'Monthly cap per study', field: 'budget', message: `The budget is above this study's monthly ad cap of $${cap}.`, evidence: `$${d.budget.amount}`, source: 'Study ad cap' });
  }
  if (!(Number(d.budget.amount) > 0)) {
    v.push({ rule_id: 'ADS-BUDGET', rule_title: 'Budget required', field: 'budget', message: 'Enter a budget above zero.', evidence: d.budget.amount || 'empty', source: null });
  }
  return v;
}

/* ---------- Lists ---------- */

const SORTERS: Record<(typeof CAMPAIGN_SORTS)[number], (a: MockCampaign, b: MockCampaign) => number> = {
  updated_at: (a, b) => a.updated_at.localeCompare(b.updated_at),
  spend: (a, b) => Number(a.results.spend) - Number(b.results.spend),
  start_date: (a, b) => a.start_date.localeCompare(b.start_date),
  name: (a, b) => a.name.localeCompare(b.name),
};

function paged<T>(rows: T[], q: URLSearchParams) {
  const pageSize = Math.min(100, Math.max(1, Number(q.get('page_size')) || 20));
  const last = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.min(Math.max(1, Number(q.get('page')) || 1), last);
  return { items: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length, page, page_size: pageSize };
}

const needsApproval = (c: MockCampaign) => c.pending_change != null;

/* ---------- Routes ---------- */

export const ADS_ROUTES: Record<string, (req: AdsRequest) => Response> = {
  'GET /ads/account': (req) => {
    const denied = needCap(req, 'publication:manage');
    if (denied) return denied;
    return json(200, adsOf(req)?.account ?? NOT_CONNECTED);
  },

  'GET /ads/site-presets': (req) => {
    const denied = needCap(req, 'publication:manage');
    if (denied) return denied;
    return json(200, adsOf(req)?.site_presets ?? []);
  },

  'GET /ads/eligible-posts': (req) => {
    const denied = needCap(req, 'publication:manage');
    if (denied) return denied;
    const words = (req.query.get('q') ?? '').toLowerCase();
    const one = req.query.get('publication_id');
    const rows = (adsOf(req)?.eligible_posts ?? [])
      .filter((p) => !one || p.publication_id === one)
      .filter((p) => !words || `${p.study_title} ${p.caption} ${p.creative_id}`.toLowerCase().includes(words))
      .sort((a, b) => b.published_at.localeCompare(a.published_at));
    return json(200, paged(rows, req.query));
  },

  'GET /ads/campaigns': (req) => {
    const denied = needCap(req, 'publication:manage');
    if (denied) return denied;
    const q = req.query;
    const words = (q.get('q') ?? '').toLowerCase();
    const base = (adsOf(req)?.campaigns ?? []).filter((c) => (!q.get('study_id') || c.study_id === q.get('study_id'))
      && (!q.get('site_preset_id') || c.audience.site_preset.preset_id === q.get('site_preset_id'))
      && (!words || `${c.name} ${c.study_title} ${c.campaign_id}`.toLowerCase().includes(words))
      && (!q.get('from') || c.start_date >= (q.get('from') ?? ''))
      && (!q.get('to') || c.start_date <= (q.get('to') ?? '')));
    const counts: Record<string, number> = { ALL: base.length, NEEDS_APPROVAL: base.filter(needsApproval).length };
    for (const c of base) counts[c.status] = (counts[c.status] ?? 0) + 1;
    const status = q.get('status');
    const rows = base.filter((c) => !status || (status === 'NEEDS_APPROVAL' ? needsApproval(c) : c.status === status));
    const [key, dir] = (q.get('sort') ?? 'updated_at.desc').split('.');
    const sorter = SORTERS[key as keyof typeof SORTERS] ?? SORTERS.updated_at;
    rows.sort((a, b) => (dir === 'asc' ? 1 : -1) * sorter(a, b));
    const page = paged(rows, q);
    return json(200, { ...page, items: page.items.map((c) => { const { audit: _a, ...r } = read(c, req.user); return r; }), counts });
  },

  'GET /ads/campaigns/:id': (req) => {
    const denied = needCap(req, 'publication:manage');
    if (denied) return denied;
    const c = adsOf(req)?.campaigns.find((x) => x.campaign_id === req.params.id);
    return c ? json(200, read(c, req.user)) : problem(404, 'NOT_FOUND', 'This campaign does not exist or is not available to you.');
  },

  'POST /ads/campaigns/check': (req) => {
    const denied = needCap(req, 'publication:manage');
    if (denied) return denied;
    const ads = adsOf(req);
    if (!ads) return problem(409, 'AD_ACCOUNT_NOT_CONNECTED', 'No ad account is connected.');
    const violations = checkDraft(ads, req.body as CampaignDraft);
    return json(200, { allowed: violations.length === 0, violations });
  },

  'POST /ads/campaigns': (req) => {
    const denied = needCap(req, 'publication:manage');
    if (denied) return denied;
    const ads = adsOf(req);
    if (ads?.account.state !== 'CONNECTED') return problem(409, 'AD_ACCOUNT_NOT_CONNECTED', 'The ad account is not connected, so no campaign can be created.');
    if (ads.account.emergency_stop) return problem(409, 'EMERGENCY_STOP', 'The emergency stop is on. No campaign can be created until it is lifted.');
    // Same Idempotency-Key, same campaign: a retried click never creates two (NRC-52).
    const key = req.idempotencyKey ? `${req.tenantId}:${req.idempotencyKey}` : null;
    const again = key ? ads.campaigns.find((c) => c.campaign_id === created.get(key)) : undefined;
    if (again) return json(200, read(again, req.user));
    const d = req.body as CampaignDraft;
    const violations = checkDraft(ads, d);
    if (violations.length) return problem(422, 'AD_RULES_FAILED', 'The ad breaks one or more rules. Nothing was created.', { violations });
    const post = ads.eligible_posts.find((p) => p.publication_id === d.publication_id)!;
    const site = ads.site_presets.find((s) => s.preset_id === d.site_preset_id) ?? ads.site_presets[0];
    const now = new Date().toISOString();
    const id = `sim-camp-${crypto.randomUUID().slice(0, 6)}`;
    const c: MockCampaign = {
      campaign_id: id, name: `${post.study_title} · ${site.label}`, status: 'PENDING_ACTIVATION', status_reason: 'Created paused. A second person must activate it.',
      study_id: post.study_id, study_title: post.study_title, irb_number: post.irb_number,
      source_post: { publication_id: post.publication_id, creative_id: post.creative_id, creative_version: post.creative_version, caption: post.caption, page_name: post.page_name, permalink: post.permalink },
      audience: { site_preset: site, age_min: d.age_min, age_max: d.age_max, language: d.language },
      budget: d.budget, currency: ads.account.currency ?? 'USD', start_date: d.start_date, end_date: d.end_date,
      monthly_cap: ads.monthly_caps[post.study_id] ? { cap: ads.monthly_caps[post.study_id], used: '0.00' } : null,
      results: { spend: '0.00', impressions: 0, clicks: 0, results: 0, result_label: 'Link clicks', last_synced_at: null, freshness: 'UNAVAILABLE', pacing_alert: false },
      pending_change: { change_id: `sim-chg-${crypto.randomUUID().slice(0, 6)}`, kind: 'ACTIVATE', new_budget: null, requested_by: req.user.display_name, requested_by_id: req.user.user_id, requested_at: now, note: null },
      created_by: req.user.display_name, created_at: now, updated_at: now, audit: [],
    };
    audit(c, req.user, 'Created the campaign paused and asked for activation');
    ads.campaigns.unshift(c);
    post.campaigns += 1;
    if (key) created.set(key, id);
    return json(201, read(c, req.user));
  },

  'POST /ads/campaigns/:id/changes': (req) => {
    const denied = needCap(req, 'publication:manage');
    if (denied) return denied;
    const ads = adsOf(req);
    const c = ads?.campaigns.find((x) => x.campaign_id === req.params.id);
    if (!ads || !c) return problem(404, 'NOT_FOUND', 'This campaign does not exist or is not available to you.');
    if (c.pending_change) return problem(409, 'CHANGE_PENDING', 'Another change is waiting for approval. Decide that one first.');
    const body = req.body as { kind: ChangeKind; new_budget?: Budget; note?: string };
    const allowed: Record<ChangeKind, boolean> = {
      ACTIVATE: c.status === 'PENDING_ACTIVATION', PAUSE: c.status === 'ACTIVE', RESUME: c.status === 'PAUSED', BUDGET: ['ACTIVE', 'PAUSED', 'PENDING_ACTIVATION'].includes(c.status),
    };
    if (!allowed[body.kind]) return problem(409, 'INVALID_STATE', 'This change does not fit the campaign\'s status now.');
    if ((body.kind === 'ACTIVATE' || body.kind === 'RESUME') && ads.account.emergency_stop) return problem(409, 'EMERGENCY_STOP', 'The emergency stop is on. Lift it before running ads again.');
    if (body.kind === 'BUDGET' && !(Number(body.new_budget?.amount) > 0)) return problem(422, 'VALIDATION_FAILED', 'Enter a budget above zero.');
    c.pending_change = {
      change_id: `sim-chg-${crypto.randomUUID().slice(0, 6)}`, kind: body.kind, new_budget: body.kind === 'BUDGET' ? body.new_budget ?? null : null,
      requested_by: req.user.display_name, requested_by_id: req.user.user_id, requested_at: new Date().toISOString(), note: body.note?.trim() || null,
    };
    audit(c, req.user, `Asked to ${CHANGE_VERB[body.kind]}`);
    return json(200, read(c, req.user));
  },

  'POST /ads/campaigns/:id/changes/:changeId/approve': (req) => decide(req, true),
  'POST /ads/campaigns/:id/changes/:changeId/reject': (req) => decide(req, false),

  'POST /ads/emergency-stop': (req) => {
    const denied = needCap(req, 'publication:manage');
    if (denied) return denied;
    const ads = adsOf(req);
    if (!ads) return problem(409, 'AD_ACCOUNT_NOT_CONNECTED', 'No ad account is connected.');
    let n = 0;
    for (const c of ads.campaigns) {
      if (c.status === 'ACTIVE' || c.status === 'PENDING_ACTIVATION') {
        c.status = 'PAUSED'; c.status_reason = 'Paused by the emergency stop.'; n++;
        c.pending_change = null;
        audit(c, req.user, 'Paused by the emergency stop');
      }
    }
    const reason = String((req.body as { reason?: string })?.reason ?? '').trim() || 'No reason given';
    ads.account.emergency_stop = { stopped_by: req.user.display_name, stopped_at: new Date().toISOString(), reason, campaigns_paused: n };
    return json(200, ads.account);
  },

  'POST /ads/emergency-stop/lift': (req) => {
    const denied = needCap(req, 'approval:decide');
    if (denied) return denied;
    const ads = adsOf(req);
    if (!ads) return problem(409, 'AD_ACCOUNT_NOT_CONNECTED', 'No ad account is connected.');
    ads.account.emergency_stop = null;
    return json(200, ads.account);
  },
};

const CHANGE_VERB: Record<ChangeKind, string> = { ACTIVATE: 'activate', PAUSE: 'pause', RESUME: 'resume', BUDGET: 'change the budget' };

function decide(req: AdsRequest, approve: boolean): Response {
  const denied = needCap(req, 'approval:decide');
  if (denied) return denied;
  const ads = adsOf(req);
  const c = ads?.campaigns.find((x) => x.campaign_id === req.params.id);
  if (!ads || !c) return problem(404, 'NOT_FOUND', 'This campaign does not exist or is not available to you.');
  const p = c.pending_change;
  if (p?.change_id !== req.params.changeId) return problem(409, 'CHANGE_GONE', 'This request was already decided or withdrawn. Reload to see the campaign now.');
  if (p.requested_by_id === req.user.user_id) return problem(403, 'SELF_APPROVAL', 'You asked for this change, so another person must decide it.');
  if (approve && (p.kind === 'ACTIVATE' || p.kind === 'RESUME') && ads.account.emergency_stop) return problem(409, 'EMERGENCY_STOP', 'The emergency stop is on. Lift it before running ads again.');
  c.pending_change = null;
  if (approve) {
    if (p.kind === 'ACTIVATE' || p.kind === 'RESUME') { c.status = 'ACTIVE'; c.status_reason = null; }
    if (p.kind === 'PAUSE') { c.status = 'PAUSED'; c.status_reason = `Paused at ${p.requested_by}'s request.`; }
    if (p.kind === 'BUDGET' && p.new_budget) c.budget = p.new_budget;
  } else if (p.kind === 'ACTIVATE') {
    c.status_reason = 'Activation was rejected. It stays paused.';
  }
  audit(c, req.user, `${approve ? 'Approved' : 'Rejected'} ${p.requested_by}'s request to ${CHANGE_VERB[p.kind]}`);
  return json(200, read(c, req.user));
}
