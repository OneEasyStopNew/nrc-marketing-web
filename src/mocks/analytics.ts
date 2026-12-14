import type { Schemas } from '@/api/schemas.gen';
import type { Attempt } from '@/api/usage';
import type { MockCreative, MockValidationRun } from './types';
import { json, needCap, problem, type MetaRequest } from './metaAccounts';
import { mockServer } from './server';
import type { SocialAnalytics } from '@/api/analytics';
import nrc45 from '@/api/__fixtures__/analytics.nrc45.json';

/**
 * Fake analytics (API main, app/services/analytics/*): GET /analytics/generation, /validation and
 * /social. Every route needs analytics:read; provider spend also needs spend:read. Dates are local
 * days in the viewer's time zone, to_date inclusive, at most 366 days. Image jobs are the usage
 * attempts in dummy data; validation figures are the fake server's runs. Social answers as Dinesh's
 * API PR #101 (NRC-45) does: approvals, publications and Meta engagement come from #101's own
 * synthetic sample (posts of 1 to 7 Dec 2026), shown when the dates hold that week.
 */

type Req = MetaRequest;
type Window = Schemas['AnalyticsWindow'];
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_WINDOW_DAYS = 366;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const invalid = (field: string, msg: string): Response =>
  problem(422, 'VALIDATION_FAILED', 'Some fields need a fix.', { fields: [{ loc: ['query', field], msg, type: 'value_error' }] });

/** Offset of a time zone from UTC at an instant, in ms (positive east of UTC). */
function offsetMs(at: Date, timeZone: string): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(at).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(at.getTime() / 1000) * 1000;
}
/** Local midnight of a YYYY-MM-DD day in a zone, as a UTC instant. */
function midnight(day: string, timeZone: string): Date {
  const guess = new Date(`${day}T00:00:00Z`);
  return new Date(guess.getTime() - offsetMs(guess, timeZone));
}
const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const localDay = (iso: string, timeZone: string): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));

interface Scope { window: Window; studyId: string | null; inWindow: (iso: string) => boolean; creatives: Map<string, MockCreative> }

/** The checks resolve_scope makes, in its order: filters, then study, then time zone. */
function scopeOf(req: Req, cap: 'analytics:read'): Scope | Response {
  const denied = needCap(req, cap);
  if (denied) return denied;
  const from = req.query.get('from_date');
  const to = req.query.get('to_date');
  const tz = req.query.get('time_zone');
  if (!from || !DATE.test(from)) return invalid('from_date', 'Use a date such as 2026-11-01.');
  if (!to || !DATE.test(to)) return invalid('to_date', 'Use a date such as 2026-11-30.');
  if (!tz || !/^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/.test(tz)) return invalid('time_zone', 'Use an IANA time zone name, e.g. Asia/Kolkata or UTC.');
  if (to < from) return invalid('to_date', 'to_date must not be before from_date');
  if ((Date.parse(to) - Date.parse(from)) / DAY_MS >= MAX_WINDOW_DAYS) return invalid('to_date', `the range may cover at most ${MAX_WINDOW_DAYS} days`);
  const studyId = req.query.get('study_id');
  const studies = (req.data.STUDIES[req.tenantId ?? ''] ?? []).map((s) => s.study_id);
  if (studyId && !studies.includes(studyId)) return problem(404, 'NOT_FOUND', 'Study not found.');
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); } catch {
    return problem(422, 'UNKNOWN_TIME_ZONE', 'time_zone must be an IANA time zone name, e.g. Asia/Kolkata or UTC.', { field: 'time_zone' });
  }
  const start = midnight(from, tz);
  const end = midnight(addDays(to, 1), tz);
  const now = new Date();
  const creatives = new Map([...mockServer.creatives(req.data.CREATIVES).values()]
    .filter((c) => c.tenant_id === req.tenantId && (!studyId || c.study_id === studyId) && studies.includes(c.study_id))
    .map((c) => [c.id, c]));
  return {
    window: { from_date: from, to_date: to, time_zone: tz, start_at: start.toISOString(), end_at: end.toISOString(), as_of: now.toISOString(), period_closed: end <= now },
    studyId,
    inWindow: (iso) => { const t = Date.parse(iso); return t >= start.getTime() && t < end.getTime(); },
    creatives,
  };
}

const rate = (part: number, whole: number): number | null => (whole ? part / whole : null);
const everyDay = (w: Window): string[] => {
  const n = Math.round((Date.parse(w.to_date) - Date.parse(w.from_date)) / DAY_MS) + 1;
  return Array.from({ length: n }, (_, i) => addDays(w.from_date, i));
};
const live = (source: Schemas['AnalyticsSource'], s: Scope, dates: string[], unsettled: number): Schemas['LiveSource'] => ({
  status: 'live', source, as_of: s.window.as_of, latest_record_at: dates.sort().at(-1) ?? null,
  unsettled_records: unsettled, complete: s.window.period_closed && unsettled === 0,
});
const unavailable = (reason: Schemas['UnavailableReason'], message: string, ...depends_on: string[]): Schemas['Unavailable'] =>
  ({ status: 'unavailable', reason, message, depends_on });
const micros = (usd: string): number => Math.round(Number(usd) * 1_000_000);
const usd = (m: number): string => (m / 1_000_000).toFixed(6);
const percentile = (sorted: number[], p: number): number | null => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] : null);

/* ---------- Generation ---------- */

/** A usage attempt read as an image job's execution state. */
function jobState(a: Attempt): Schemas['ExecutionState'] {
  if (a.status === 'RESERVED') return 'RUNNING';
  if (a.status === 'UNKNOWN') return 'UNKNOWN';
  if (a.status === 'FAILED' || a.status === 'REFUNDED' || a.outcome === 'NO_OUTPUT') return 'FAILED';
  return 'SUCCEEDED';
}

function generation(req: Req): Response {
  const s = scopeOf(req, 'analytics:read');
  if (s instanceof Response) return s;
  const attempts = (req.data.USAGE?.[req.tenantId ?? '']?.attempts ?? [])
    .filter((a) => a.kind === 'image' && s.creatives.has(a.creative_id) && s.inWindow(a.created_at)) as Attempt[];
  const states = attempts.map(jobState);
  const countOf = (st: Schemas['ExecutionState']) => states.filter((x) => x === st).length;
  const succeeded = countOf('SUCCEEDED');
  const failed = countOf('FAILED');
  // The dummy attempts keep no finish time; reconciled_at stands in for it.
  const durations = attempts.filter((a, i) => states[i] === 'SUCCEEDED' && a.reconciled_at)
    .map((a) => Date.parse(a.reconciled_at!) - Date.parse(a.created_at)).filter((d) => d >= 0).sort((a, b) => a - b);
  const models = [...new Set(attempts.map((a) => a.model))];
  const byModel = models.map((model) => {
    const rows = attempts.map((a, i) => ({ a, st: states[i] })).filter((x) => x.a.model === model);
    return { provider: null, model, jobs: rows.length, succeeded: rows.filter((x) => x.st === 'SUCCEEDED').length, failed: rows.filter((x) => x.st === 'FAILED').length, unknown: rows.filter((x) => x.st === 'UNKNOWN').length };
  }).sort((a, b) => b.jobs - a.jobs).slice(0, 20);
  const stated = attempts.filter((a) => a.confirmed != null && a.status === 'CONFIRMED');
  const estimateOnly = attempts.filter((a) => a.confirmed == null && a.status === 'CONFIRMED');
  const reserved = attempts.filter((a) => a.status === 'RESERVED' || a.status === 'UNKNOWN');
  const sum = (rows: Attempt[], f: (a: Attempt) => string) => rows.reduce((t, a) => t + micros(f(a)), 0);
  const spendOf = (rows: Attempt[]) => ({
    stated: sum(rows.filter((a) => stated.includes(a)), (a) => a.confirmed!), estimate: sum(rows.filter((a) => estimateOnly.includes(a)), (a) => a.estimated),
    reserved: sum(rows.filter((a) => reserved.includes(a)), (a) => a.estimated),
  });
  const all = spendOf(attempts);
  const canSpend = !needCap(req, 'spend:read');
  const body: Schemas['GenerationAnalytics'] = {
    window: s.window,
    sources: [live('jobs', s, attempts.map((a) => a.created_at), countOf('RUNNING')), live('credit_reservations', s, [], reserved.length), live('assets', s, [], 0),
      ...(canSpend ? [live('usage_ledger', s, [], reserved.length)] : [])],
    totals: {
      jobs: attempts.length, succeeded, failed, cancelled: 0, unknown: countOf('UNKNOWN'), needs_review: 0, in_progress: countOf('RUNNING'),
      failed_attempts: failed, jobs_with_failed_attempts: failed, success_rate: rate(succeeded, succeeded + failed), assets_generated: succeeded,
    },
    by_state: (['SUCCEEDED', 'FAILED', 'UNKNOWN', 'RUNNING'] as const).map((state) => ({ state, jobs: countOf(state) })).filter((x) => x.jobs > 0),
    durations: {
      sample_jobs: durations.length,
      mean_ms: durations.length ? Math.round(durations.reduce((t, d) => t + d, 0) / durations.length) : null,
      p50_ms: percentile(durations, 0.5), p95_ms: percentile(durations, 0.95), max_ms: durations.at(-1) ?? null,
    },
    top_failure_codes: failed ? [{ failure_code: 'PROVIDER_FAILED', jobs: failed }] : [],
    by_model: byModel,
    daily: everyDay(s.window).map((day) => {
      const rows = attempts.map((a, i) => ({ a, st: states[i] })).filter((x) => localDay(x.a.created_at, s.window.time_zone) === day);
      return { day, jobs: rows.length, succeeded: rows.filter((x) => x.st === 'SUCCEEDED').length, failed: rows.filter((x) => x.st === 'FAILED').length };
    }),
    credits: {
      reservations: attempts.length, reserved: countOf('RUNNING'), held: countOf('UNKNOWN'), committed: succeeded, released: failed,
      units_reserved: attempts.length, units_committed: succeeded, units_outstanding: countOf('RUNNING') + countOf('UNKNOWN'),
    },
    spend: canSpend ? {
      status: 'available', currency: 'USD',
      ledger_committed_usd: usd(all.stated + all.estimate), ledger_committed_jobs: stated.length + estimateOnly.length,
      provider_reported_usd: usd(all.stated), provider_reported_jobs: stated.length,
      estimate_only_usd: usd(all.estimate), estimate_only_jobs: estimateOnly.length,
      reserved_usd: usd(all.reserved), reserved_jobs: reserved.length,
      released_jobs: failed, unreserved_jobs: 0,
      by_model: models.map((model) => {
        const m = spendOf(attempts.filter((a) => a.model === model));
        return { provider: null, model, ledger_committed_usd: usd(m.stated + m.estimate), provider_reported_usd: usd(m.stated), estimate_only_usd: usd(m.estimate), reserved_usd: usd(m.reserved) };
      }),
      confirmed_billed: unavailable('DEPENDENCY_NOT_BUILT', 'Billed amounts come from provider invoices, which are not imported yet.', 'NRC-42'),
      cost_per_usable_output: unavailable('DEPENDENCY_NOT_BUILT', 'Needs billed amounts and which images were used in a post.', 'NRC-42'),
    } : unavailable('NOT_PERMITTED', 'Your role cannot see provider spend.'),
  };
  return json(200, body);
}

/* ---------- Validation ---------- */

type Run = Schemas['ValidationRunRead'];
const outcomes = (runs: Run[]): Schemas['OutcomeCounts'] => {
  const finished = runs.filter((r) => r.outcome != null).length;
  const passed = runs.filter((r) => r.outcome === 'PASS').length;
  const failed = runs.filter((r) => r.outcome === 'FAIL').length;
  const needsReview = runs.filter((r) => r.outcome === 'NEEDS_REVIEW').length;
  return { runs: runs.length, finished, passed, failed, needs_review: needsReview, pass_rate: rate(passed, finished), fail_rate: rate(failed, finished), needs_review_rate: rate(needsReview, finished) };
};

function validation(req: Req): Response {
  const s = scopeOf(req, 'analytics:read');
  if (s instanceof Response) return s;
  const stored = [...mockServer.runs(req.data.VALIDATION_RUNS).values()]
    .filter((r: MockValidationRun) => r.tenant_id === req.tenantId && s.creatives.has(r.creative_id) && s.inWindow(new Date(r.started_ms).toISOString()));
  const runs = stored.map((r) => r.final);
  const textRuns = runs.filter((r): r is typeof r & { input_kind: 'brief' | 'text' } => r.input_kind === 'brief' || r.input_kind === 'text');
  const issues = new Map<string, Schemas['RuleIssue']>();
  for (const r of textRuns) for (const x of r.rule_results) {
    if (x.result !== 'FAIL' && x.result !== 'NEEDS_REVIEW' && x.result !== 'UNABLE_TO_ASSESS') continue;
    const i = issues.get(x.rule_id) ?? { rule_id: x.rule_id, mandatory: false, failed: 0, needs_review: 0, unable_to_assess: 0 };
    i.mandatory ||= x.mandatory;
    if (x.result === 'FAIL') i.failed += 1; else if (x.result === 'NEEDS_REVIEW') i.needs_review += 1; else i.unable_to_assess += 1;
    issues.set(x.rule_id, i);
  }
  const ranked = [...issues.values()].sort((a, b) => b.failed - a.failed || b.needs_review - a.needs_review || a.rule_id.localeCompare(b.rule_id));
  const gaps = new Map<string | null, number>();
  for (const r of textRuns) for (const g of r.coverage_gaps) gaps.set(g.rule_id ?? null, (gaps.get(g.rule_id ?? null) ?? 0) + 1);
  // One checked item per creative and input kind, in run order.
  const items = new Map<string, Run[]>();
  for (const [i, r] of textRuns.entries()) {
    const key = `${stored[runs.indexOf(r)]?.creative_id ?? i}:${r.input_kind}`;
    items.set(key, [...(items.get(key) ?? []), r]);
  }
  const itemRuns = [...items.values()];
  const body: Schemas['ValidationAnalytics'] = {
    window: s.window,
    sources: [live('validation_runs', s, stored.map((r) => new Date(r.started_ms).toISOString()), stored.filter((r) => Date.now() < r.started_ms + 5000).length)],
    totals: outcomes(textRuns),
    by_input_kind: (['brief', 'text'] as const).map((k) => ({ input_kind: k, ...outcomes(textRuns.filter((r) => r.input_kind === k)) })),
    image: unavailable('DEPENDENCY_NOT_BUILT', 'Image checks are not stored as validation runs yet.', 'NRC-8'),
    rule_issues: ranked.slice(0, 20),
    rules_with_issues: ranked.length,
    coverage: {
      runs_with_gaps: textRuns.filter((r) => r.coverage_gaps.length > 0).length,
      gaps_total: [...gaps.values()].reduce((t, n) => t + n, 0),
      runs_without_policy_context: textRuns.filter((r) => r.policy_bundle_version == null).length,
      by_rule: [...gaps.entries()].map(([rule_id, n]) => ({ rule_id, gaps: n })).sort((a, b) => b.gaps - a.gaps).slice(0, 10),
    },
    corrections: {
      items_checked: itemRuns.length,
      passed_first_run: itemRuns.filter((rs) => rs[0].outcome === 'PASS').length,
      passed_after_correction: itemRuns.filter((rs) => rs[0].outcome !== 'PASS' && rs.some((r) => r.outcome === 'PASS')).length,
      not_passed: itemRuns.filter((rs) => !rs.some((r) => r.outcome === 'PASS')).length,
      revalidation_runs: itemRuns.reduce((t, rs) => t + rs.length - 1, 0),
    },
    daily: everyDay(s.window).map((day) => {
      const rows = textRuns.filter((r, i) => localDay(new Date(stored[runs.indexOf(r)]?.started_ms ?? i).toISOString(), s.window.time_zone) === day);
      const o = outcomes(rows);
      return { day, runs: o.runs, passed: o.passed, failed: o.failed, needs_review: o.needs_review };
    }),
  };
  return json(200, body);
}

/* ---------- Social ---------- */

type Metric = Schemas['MetricCapability'];
const m = (metric: Metric['metric'], support: Metric['support'], provider_metrics: string[] = [], note: string | null = null): Metric => ({ metric, support, provider_metrics, note });

/**
 * Two of the eight networks of API main's capability map (app/services/analytics/channel_metrics.py,
 * checked against the providers' docs on 1 Dec 2026), copied as they are: the ones Marketing publishes to.
 */
const CHANNEL_CAPABILITIES: Schemas['ChannelCapability'][] = [
  {
    network: 'facebook', api: 'Graph API Page/Post insights', api_version: 'v27.0', checked_on: '2026-12-01', connector_ticket: 'NRC-14', collecting: false,
    metrics: [
      m('views', 'supported', ['post_media_view'], 'Counts every play or display; not a 3s view.'),
      m('impressions', 'unsupported', [], 'post_impressions* deprecated 15 Nov 2025 (use views).'),
      m('reach', 'supported', ['post_total_media_view_unique']),
      m('reactions', 'supported', ['post_reactions_by_type_total']),
      m('comments', 'unverified', [], 'Not an insights metric; likely a Post field, not checked.'),
      m('shares', 'unverified', [], 'Not an insights metric; likely a Post field, not checked.'),
      m('saves', 'unsupported'),
      m('clicks', 'supported', ['post_clicks', 'post_clicks_by_type']),
      m('watch_time', 'restricted', ['post_video_view_time', 'post_video_avg_time_watched'], 'Video posts only.'),
    ],
    notes: ['Needs read_insights and pages_read_engagement with a Page token (ANALYZE task).', 'Most metrics refresh every 24 hours; since/until spans at most 90 days; 2-year history.'],
    docs: ['https://developers.facebook.com/docs/graph-api/reference/v24.0/insights'],
  },
  {
    network: 'instagram', api: 'Instagram Graph API media insights', api_version: 'v27.0', checked_on: '2026-12-01', connector_ticket: 'NRC-15', collecting: false,
    metrics: [
      m('views', 'supported', ['views'], 'Plays and displays including replays; not unique.'),
      m('impressions', 'unsupported', [], 'impressions deprecated in v22 (21 Apr 2025).'),
      m('reach', 'supported', ['reach']),
      m('reactions', 'supported', ['likes']),
      m('comments', 'supported', ['comments']),
      m('shares', 'supported', ['shares']),
      m('saves', 'supported', ['saved']),
      m('clicks', 'restricted', ['link_clicks'], 'Stories only.'),
      m('watch_time', 'restricted', ['ig_reels_avg_watch_time', 'ig_reels_video_view_total_time'], 'Reels only.'),
    ],
    notes: ['Up to 48 hours delay; Story metrics live 24 hours only; albums have no insights.'],
    docs: ['https://developers.facebook.com/docs/instagram-platform/reference/instagram-media/insights'],
  },
];

/** #101's own sample answer (contracts/examples/analytics.json, "social"): a closed week, 1 to 7 Dec 2026. */
const SAMPLE = nrc45.social.body as unknown as SocialAnalytics;
const SAMPLE_FROM = '2026-12-01';
const SAMPLE_TO = '2026-12-07';

function social(req: Req): Response {
  const s = scopeOf(req, 'analytics:read');
  if (s instanceof Response) return s;
  const src = (source: Schemas['AnalyticsSource'], reason: Schemas['UnavailableReason'], message: string, ...depends_on: string[]): Schemas['UnavailableSource'] =>
    ({ status: 'unavailable', source, reason, message, depends_on });
  // The sample week counts only when the chosen dates hold all of it; otherwise nothing was published.
  const holds = s.window.from_date <= SAMPLE_FROM && s.window.to_date >= SAMPLE_TO;
  const empty: SocialAnalytics['engagement'] = { status: 'available', networks_collected: ['facebook', 'instagram'], posts_total: 0, posts: [], by_account: [], by_network: [], by_day: [] };
  const body: SocialAnalytics = {
    window: s.window,
    sources: [
      ...SAMPLE.sources.filter((x) => x.source !== 'usage_ledger').map((x) => ({ ...x, as_of: s.window.as_of })),
      src('usage_ledger', 'DEPENDENCY_NOT_BUILT', 'Per-post usage needs the usage ledger.', 'NRC-42'),
    ],
    approvals: holds ? SAMPLE.approvals : { status: 'available', approved: 0, approved_creatives: 0, fresh: 0, rejected: 0, changes_requested: 0 },
    publications: holds ? SAMPLE.publications : { status: 'available', published: 0, published_by_network: [], simulated: 0, unknown: 0, in_progress: 0, failed: 0 },
    engagement: holds ? SAMPLE.engagement : empty,
    per_post_usage: unavailable('DEPENDENCY_NOT_BUILT', 'Generation usage and confirmed charges per post come from the usage ledger.', 'NRC-42'),
    cost_per_published_post: unavailable('DEPENDENCY_NOT_BUILT', 'Needs per-post usage, with a reused asset charged once.', 'NRC-42'),
    channel_capabilities: CHANNEL_CAPABILITIES.map((c) => ({ ...c, collecting: true, metrics: c.metrics.map((x) => ({ ...x })) })),
  };
  return json(200, body);
}

export const ANALYTICS_ROUTES: Record<string, (req: MetaRequest) => Response | Promise<Response>> = {
  'GET /analytics/generation': generation,
  'GET /analytics/validation': validation,
  'GET /analytics/social': social,
};
