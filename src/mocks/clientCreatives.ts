import type { Capability } from '@/api/session';
import type { Schemas } from '@/api/schemas.gen';
import type { ApprovalRead } from '@/api/approvals';
import type { DummyUser, MockData } from './types';
import { workspaceFor } from './server';
import { evaluate } from './validator';

/**
 * Fake "Check an existing post" for simulation mode, following the backend's NRC-40 contract
 * (API main, 7 Dec 2026; contracts/examples/nrc40.json). A post is the client's caption plus READY
 * uploads of the same study; every version is kept; a report combines the caption, image, video,
 * disclosure and cross-media checks. The caption and the disclosures are checked with the placeholder
 * rules; each image is "checked" as API #99 does with NRC-8 (one media check per image, no words
 * read, so it passes); video answers "not available yet" and blocks readiness. Correction proposals
 * and paid regeneration are not available. A ready post can be approved and published (API #99): the
 * review itself is faked in mocks/api.ts, which reads the post through clientForReview below.
 * Nothing here proves anything about compliance.
 */

interface ClientRequest {
  data: MockData;
  user: DummyUser;
  tenantId: string | null;
  ifMatch: string | null;
  idempotencyKey: string | null;
  params: Record<string, string>;
  query: URLSearchParams;
  body: unknown;
}
type Creative = Schemas['ClientCreativeRead'];
type Version = Schemas['ClientCreativeVersionRead'];
type Report = Schemas['ValidationReportRead'];
type Component = Schemas['ComponentReport'];

interface Stored {
  tenant_id: string;
  id: string;
  study_id: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  versions: Version[];
  reports: Report[];
  /** Review decisions of this post (API #99), oldest first, with the key and body each was sent with. */
  decisions?: ClientDecision[];
}

/** One recorded decision on a checked client post. */
export interface ClientDecision { key: string; payload: string; approval: ApprovalRead }

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const problem = (status: number, code: string, message: string, details: unknown = null, retryable = false): Response =>
  json(status, { code, message, request_id: `sim-${crypto.randomUUID().slice(0, 8)}`, retryable, details });
const fields = (loc: string[], msg: string): Response =>
  json(422, { code: 'VALIDATION_ERROR', message: 'Some fields are not valid.', request_id: `sim-${crypto.randomUUID().slice(0, 8)}`, retryable: false, details: [{ loc, msg, type: 'value_error' }] });

const STORE_KEY = 'nrc.sim.client-creatives';
let store: Map<string, Stored> | null = null;
const keys = new Map<string, { payload: string; answer: { status: number; body: unknown; etag?: string } }>();

function creatives(): Map<string, Stored> {
  if (!store) {
    store = new Map();
    // Written only by this module in this tab (simulation, development only).
    try {
      for (const c of JSON.parse(sessionStorage.getItem(STORE_KEY) ?? '[]') as Stored[]) store.set(c.id, c);
    } catch { /* start empty */ }
  }
  return store;
}
function save(): void {
  try { sessionStorage.setItem(STORE_KEY, JSON.stringify([...creatives().values()])); } catch { /* storage blocked */ }
}

const VIDEO_WAITS_ON = 'NRC-9 video validation (Firoz)';
const CROSS_MEDIA_WAITS_ON = 'NRC-8 OCR text (PR #36) and NRC-9 transcripts (Firoz)';
const CORRECTIONS_OFF = 'Correction proposals (NRC-11) are not available yet.';
const REGENERATION_OFF = 'Paid regeneration is not available yet. Replace the media by hand.';
/** The placeholder disclosure the dummy captions carry; real wording comes from the study. */
const DISCLOSURE = /research study/i;

function need(req: ClientRequest, cap: Capability): Response | null {
  const grant = req.user.grants[req.tenantId ?? ''];
  return grant?.capabilities.includes(cap) ? null : problem(403, 'FORBIDDEN', 'Your role does not allow this.');
}

function find(req: ClientRequest): Stored | undefined {
  const c = creatives().get(req.params.id);
  return c?.tenant_id === req.tenantId ? c : undefined;
}
const notFound = (): Response => problem(404, 'NOT_FOUND', 'This post does not exist or is not available to you.');
const current = (c: Stored): Version => c.versions[c.versions.length - 1];

/** Replays an earlier answer for the same key and body; refuses the key with another body. */
function replay(req: ClientRequest, scope: string): { hit: Response | null; remember: (status: number, body: unknown, etag?: string) => Response } {
  const key = req.idempotencyKey;
  const remember = (status: number, body: unknown, etag?: string): Response => {
    if (key) keys.set(`${req.tenantId}:${scope}:${key}`, { payload: JSON.stringify(req.body ?? null), answer: { status, body, etag } });
    return json(status, body, etag ? { ETag: etag } : {});
  };
  if (!key || !/^[A-Za-z0-9_-]{8,128}$/.test(key)) return { hit: fields(['header', 'Idempotency-Key'], 'Send an Idempotency-Key of 8 to 128 letters, digits, _ or -.'), remember };
  const earlier = keys.get(`${req.tenantId}:${scope}:${key}`);
  if (!earlier) return { hit: null, remember };
  if (earlier.payload !== JSON.stringify(req.body ?? null)) return { hit: problem(409, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used with a different request.'), remember };
  return { hit: json(earlier.answer.status, earlier.answer.body, { 'Idempotent-Replayed': 'true', ...(earlier.answer.etag ? { ETag: earlier.answer.etag } : {}) }), remember };
}

/** The uploads, in the order given: only READY uploads of the same study qualify. */
function resolveMedia(req: ClientRequest, studyId: string, assetIds: string[]): Version['media'] | Response {
  const uploads = workspaceFor(req.tenantId ?? '', req.data.WORKSPACE).media_uploads ?? [];
  const media: Version['media'] = [];
  for (const [position, assetId] of assetIds.entries()) {
    const u = uploads.find((x) => x.asset_id === assetId && x.study_id === studyId && x.status === 'READY');
    if (!u) return problem(404, 'NOT_FOUND', 'Asset not found.', { asset_id: assetId });
    media.push({
      position, asset_id: assetId, kind: u.mime_type.startsWith('video/') ? 'video' : 'image',
      storage_version_id: `sim-version-${assetId.slice(0, 8)}`, checksum_sha256: u.checksum_sha256,
    });
  }
  return media;
}

/** A feed post holds one file; a carousel up to 10 images; a post never mixes images and a video. */
function mediaProblem(media: Version['media'], postFormat: string): Response | null {
  const videos = media.filter((m) => m.kind === 'video').length;
  const most = postFormat === 'carousel' ? 10 : 1;
  if (media.length > most || (videos && media.length > 1)) return problem(422, 'CONTENT_NOT_ACCEPTED', "This content can't be validated in this form.");
  return null;
}

const contentHash = (v: Pick<Version, 'caption' | 'media'>): string => {
  const text = JSON.stringify([v.caption, v.media.map((m) => m.checksum_sha256)]);
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h.toString(16).padStart(8, '0').repeat(8);
};

function read(c: Stored): Creative {
  const v = current(c);
  const latest = [...c.reports].reverse().find((r) => r.creative_version === v.version) ?? null;
  const status: Creative['content_status'] = !latest ? 'NOT_VALIDATED' : latest.state === 'RUNNING' ? 'CHECKING' : latest.ready_for_approval ? 'READY_FOR_APPROVAL' : 'BLOCKED';
  return {
    id: c.id, study_id: c.study_id, origin: 'CLIENT_UPLOAD', workflow_mode: 'VALIDATION_ONLY', version: v.version, current: v,
    content_status: status, approval_status: 'NOT_REQUESTED',
    latest_report: latest && {
      report_id: latest.report_id, creative_version: latest.creative_version, state: latest.state, outcome: latest.outcome,
      ready_for_approval: latest.ready_for_approval, is_current: latest.is_current, created_at: latest.created_at,
    },
    created_by: c.created_by, created_at: c.created_at, updated_at: c.updated_at,
  };
}

const component = (kind: Component['component'], status: Component['status'], detail: string | null, waitsOn: string | null = null): Component => ({
  component: kind, mandatory: true, status, outcome: null, detail, waits_on: waitsOn, rule_results: [], findings: [], coverage_gaps: [],
});

/**
 * The fake combined report. The caption is checked with the placeholder rules and the disclosure
 * by looking for the placeholder words; images, video and cross-media are not available, as on API
 * main today. A report is settled at once (the backend answers in the request too).
 */
function reportOf(req: ClientRequest, c: Stored, v: Version): Report {
  const comps: Component[] = [];
  if (v.caption) {
    const r = evaluate(v.caption, req.data.VALIDATION_RULES);
    comps.push({ ...component('caption', 'COMPLETED', 'Simulation: checked with the placeholder rules.'), outcome: r.outcome, rule_results: r.rule_results, findings: r.findings, coverage_gaps: r.coverage_gaps });
  } else comps.push(component('caption', 'NOT_APPLICABLE', 'No caption.'));
  const images = v.media.some((m) => m.kind === 'image');
  const video = v.media.some((m) => m.kind === 'video');
  // As API #99: each image is checked by its own NRC-8 job. Simulation reads no words, so each passes.
  const pictures = v.media.filter((m) => m.kind === 'image');
  comps.push(images ? {
    ...component('image', 'COMPLETED', 'Simulation: each image went through the image check; no words were read.'), outcome: 'PASS',
    media_checks: pictures.map((m) => ({
      position: m.position, asset_id: m.asset_id, storage_version_id: m.storage_version_id, checksum_sha256: m.checksum_sha256,
      status: 'COMPLETED' as const, outcome: 'PASS' as const, detail: 'Simulation: no words were read on this image.', validation_run_id: `sim-run-img-${m.position}`,
    })),
  } : component('image', 'NOT_APPLICABLE', 'No images.'));
  comps.push(video ? component('video', 'NOT_AVAILABLE', 'Video audio and scene checks do not exist yet.', VIDEO_WAITS_ON) : component('video', 'NOT_APPLICABLE', 'No video.'));
  const found = !!v.caption && DISCLOSURE.test(v.caption);
  comps.push({
    ...component('disclosures', 'COMPLETED', found ? 'Required disclosure found.' : 'The required disclosure is missing from the caption and the media text.'),
    outcome: found ? 'PASS' : 'FAIL',
    rule_results: [{ rule_id: 'SIM-DISC-1', rule_version: 1, mandatory: true, result: found ? 'PASS' : 'FAIL', reason: null }],
  });
  // As API #99: the caption is read with each image's text; with a video it waits for NRC-9.
  comps.push(v.media.length && v.caption && video
    ? component('cross_media', 'NOT_AVAILABLE', 'Contradiction checks between caption and media need the media text.', CROSS_MEDIA_WAITS_ON)
    : v.media.length && v.caption
    ? { ...component('cross_media', 'COMPLETED', 'Simulation: the caption was read with the text of each image; nothing split across them.'), outcome: 'PASS' as const }
    : component('cross_media', 'NOT_APPLICABLE', 'Nothing to compare.'));

  const blockers: Report['blockers'] = [];
  for (const x of comps) {
    if (x.status === 'NOT_AVAILABLE') blockers.push({ code: 'COMPONENT_NOT_AVAILABLE', component: x.component, message: `The ${x.component} check is not available yet.` });
  }
  const outcomes = comps.flatMap((x) => (x.outcome ? [x.outcome] : []));
  const outcome: Report['outcome'] = outcomes.includes('FAIL') || blockers.length ? (outcomes.includes('FAIL') ? 'FAIL' : 'NEEDS_REVIEW') : outcomes.includes('NEEDS_REVIEW') ? 'NEEDS_REVIEW' : 'PASS';
  if (outcomes.includes('FAIL')) blockers.push({ code: 'OUTCOME_FAIL', component: null, message: 'A mandatory check failed.' });
  else if (outcome === 'NEEDS_REVIEW' && !blockers.length) blockers.push({ code: 'OUTCOME_NEEDS_REVIEW', component: null, message: 'Some findings need a person to decide.' });
  const study = (req.data.STUDIES[c.tenant_id] ?? []).find((s) => s.study_id === c.study_id);
  const now = new Date().toISOString();
  return {
    report_id: crypto.randomUUID(), creative_version: v.version, state: 'SUCCEEDED', outcome, ready_for_approval: !blockers.length && outcome === 'PASS',
    is_current: true, created_at: now, creative_id: c.id, content_sha256: v.content_sha256, media: v.media,
    policy_bundle_version: req.data.POLICY_BUNDLE_VERSION, study_snapshot_version: study?.version ?? null, components: comps, blockers,
    approval_status: 'NOT_REQUESTED', corrections_available: false, created_by: req.user.user_id, completed_at: now, invalidated_at: null, invalidation_reason: null,
  };
}

/** What the review of a checked post needs (API #99): the post, its current version and that version's current report. */
export interface ClientForReview { id: string; tenant_id: string; study_id: string; created_by: string; version: Version; report: Report | null; decisions: ClientDecision[] }

/** The post as the review reads it, or undefined when it is not in this organisation. */
export function clientForReview(req: Pick<ClientRequest, 'tenantId'>, id: string): ClientForReview | undefined {
  const c = creatives().get(id);
  if (c?.tenant_id !== req.tenantId) return undefined;
  const v = current(c);
  const report = [...c.reports].reverse().find((r) => r.creative_version === v.version && r.is_current) ?? null;
  c.decisions ??= [];
  return { id: c.id, tenant_id: c.tenant_id, study_id: c.study_id, created_by: c.created_by, version: v, report, decisions: c.decisions };
}

/** Keeps a decision with its post, so it survives a reload of the tab. */
export function recordClientDecision(post: ClientForReview, d: ClientDecision): void {
  post.decisions.push(d);
  save();
}

/** A new version makes every earlier report out of date. */
function supersede(c: Stored, by: number): void {
  const now = new Date().toISOString();
  for (const r of c.reports) {
    if (r.is_current && r.creative_version < by) Object.assign(r, { is_current: false, invalidated_at: now, invalidation_reason: `CONTENT_CHANGED: version ${by} replaced it.` });
  }
}

const etagOf = (c: Stored): string => `"${current(c).version}"`;

export const CLIENT_CREATIVE_ROUTES: Record<string, (req: ClientRequest) => Response> = {
  'POST /client-creatives': (req) => {
    const denied = need(req, 'creative:write');
    if (denied) return denied;
    const { hit, remember } = replay(req, 'client-create');
    if (hit) return hit;
    const b = (req.body ?? {}) as Partial<Schemas['ClientCreativeCreate']>;
    if (!(req.data.STUDIES[req.tenantId ?? ''] ?? []).some((s) => s.study_id === b.study_id)) return problem(404, 'NOT_FOUND', 'Study not found.');
    if (b.caption != null && [...b.caption].length > 2200) return fields(['body', 'caption'], 'String should have at most 2200 characters');
    const media = resolveMedia(req, b.study_id!, b.media_asset_ids ?? []);
    if (media instanceof Response) return media;
    if (!b.caption?.trim() && !media.length) return problem(422, 'CONTENT_NOT_ACCEPTED', 'Add a caption or at least one file to validate.');
    const bad = mediaProblem(media, b.post_format ?? 'feed_image');
    if (bad) return bad;
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const v: Version = {
      creative_id: id, version: 1, origin: 'CLIENT_UPLOAD', workflow_mode: 'VALIDATION_ONLY', change: 'INITIAL', parent_version: null, correction_proposal_id: null,
      caption: b.caption ?? null, media, language: b.language ?? 'en', channel: b.channel ?? 'facebook', post_format: b.post_format ?? 'feed_image',
      study_snapshot_version: (req.data.STUDIES[req.tenantId ?? ''] ?? []).find((s) => s.study_id === b.study_id)?.version ?? null,
      content_sha256: '', created_by: req.user.user_id, created_at: now,
    };
    v.content_sha256 = contentHash(v);
    const c: Stored = { tenant_id: req.tenantId ?? '', id, study_id: b.study_id!, created_by: req.user.user_id, created_at: now, updated_at: now, versions: [v], reports: [] };
    creatives().set(id, c);
    save();
    return remember(201, read(c), etagOf(c));
  },

  'GET /client-creatives/:id': (req) => {
    const denied = need(req, 'creative:read');
    if (denied) return denied;
    const c = find(req);
    return c ? json(200, read(c), { ETag: etagOf(c) }) : notFound();
  },

  'GET /client-creatives/:id/versions/:version': (req) => {
    const denied = need(req, 'creative:read');
    if (denied) return denied;
    const c = find(req);
    const v = c?.versions.find((x) => x.version === Number(req.params.version));
    return v ? json(200, v) : notFound();
  },

  'POST /client-creatives/:id/versions': (req) => {
    const denied = need(req, 'creative:write');
    if (denied) return denied;
    const c = find(req);
    if (!c) return notFound();
    if (!req.ifMatch) return problem(428, 'PRECONDITION_REQUIRED', 'Send If-Match with the version you edited.');
    if (req.ifMatch !== etagOf(c)) return problem(412, 'VERSION_CONFLICT', 'Someone saved a newer version.', { current_version: current(c).version });
    const { hit, remember } = replay(req, `client-replace:${c.id}`);
    if (hit) return hit;
    const b = (req.body ?? {}) as Schemas['ManualReplacement'];
    if (!('caption' in b) && !('media_asset_ids' in b)) return fields(['body'], 'send caption, media_asset_ids, or both');
    const base = current(c);
    let media = base.media;
    if (b.media_asset_ids) {
      const resolved = resolveMedia(req, c.study_id, b.media_asset_ids);
      if (resolved instanceof Response) return resolved;
      media = resolved;
    }
    const caption = 'caption' in b ? (b.caption ?? null) : base.caption;
    if (caption == null && !media.length) return problem(422, 'CONTENT_NOT_ACCEPTED', 'Keep a caption or at least one asset to validate.');
    const bad = mediaProblem(media, base.post_format);
    if (bad) return bad;
    const now = new Date().toISOString();
    const v: Version = {
      ...base, version: base.version + 1, change: 'MANUAL_REPLACEMENT', parent_version: base.version, correction_proposal_id: null,
      caption, media, created_by: req.user.user_id, created_at: now, content_sha256: '',
    };
    v.content_sha256 = contentHash(v);
    c.versions.push(v);
    c.updated_at = now;
    supersede(c, v.version);
    // Validated in the same request, as the backend does.
    c.reports.push(reportOf(req, c, v));
    save();
    return remember(201, read(c), etagOf(c));
  },

  'POST /client-creatives/:id/validation-reports': (req) => {
    const denied = need(req, 'validation:run');
    if (denied) return denied;
    const c = find(req);
    if (!c) return notFound();
    const { hit, remember } = replay(req, `client-report:${c.id}`);
    if (hit) return hit;
    const version = (req.body as { version?: number } | undefined)?.version;
    if (version !== current(c).version) return problem(412, 'VERSION_CONFLICT', 'Only the current version can be checked.', { current_version: current(c).version });
    const r = reportOf(req, c, current(c));
    c.reports.push(r);
    save();
    return remember(201, r);
  },

  'GET /client-creatives/:id/validation-reports/:reportId': (req) => {
    const denied = need(req, 'creative:read');
    if (denied) return denied;
    const r = find(req)?.reports.find((x) => x.report_id === req.params.reportId);
    return r ? json(200, r) : notFound();
  },

  'POST /client-creatives/:id/validation-reports/:reportId/refresh': (req) => {
    const denied = need(req, 'validation:run');
    if (denied) return denied;
    const r = find(req)?.reports.find((x) => x.report_id === req.params.reportId);
    return r ? json(200, r) : notFound();
  },

  'GET /client-creatives/:id/correction-proposals': (req) => {
    const denied = need(req, 'creative:read');
    if (denied) return denied;
    return find(req) ? json(200, { items: [], available: false, unavailable_reason: CORRECTIONS_OFF, next_cursor: null }) : notFound();
  },

  'POST /client-creatives/:id/correction-proposals': (req) => {
    const denied = need(req, 'creative:write');
    if (denied) return denied;
    return find(req) ? problem(501, 'CORRECTIONS_NOT_AVAILABLE', CORRECTIONS_OFF) : notFound();
  },

  'POST /client-creatives/:id/correction-proposals/:proposalId/accept': (req) => need(req, 'creative:write') ?? notFound(),
  'POST /client-creatives/:id/correction-proposals/:proposalId/reject': (req) => need(req, 'creative:write') ?? notFound(),

  'GET /client-creatives/:id/regeneration-estimate': (req) => {
    const denied = need(req, 'creative:read');
    if (denied) return denied;
    return find(req)
      ? json(200, { provider: 'simulator', estimate_max_usd: '0.09', requires_confirmation: true, available: false, unavailable_reason: REGENERATION_OFF })
      : notFound();
  },

  'POST /client-creatives/:id/regeneration-requests': (req) => {
    const denied = need(req, 'generation:run');
    if (denied) return denied;
    return find(req) ? problem(501, 'REGENERATION_NOT_AVAILABLE', REGENERATION_OFF) : notFound();
  },
};
