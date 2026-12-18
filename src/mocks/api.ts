import { API_PREFIX } from '@/config/env';
import { TENANT_HEADER } from '@/api/http';
import type { Capability, ContextWire, MeWire } from '@/api/session';
import { CAPTION_MAX, PROMPT_MAX, type Creative } from '@/api/creatives';
import type { DummyUser, MockTextKind, MockAsset, MockCreative, MockData, MockJob, MockMediaUpload, MockPolicyBundle, MockPolicySource, MockTextSet, MockValidationRun, MockWorkspace } from './types';
import { fromMicros, sumMoney, toMicros, type Balance } from '@/api/usage';
import type { Schemas } from '@/api/schemas.gen';
import type { ValidationContext, ValidationRun as ValidationRunRead } from '@/api/validations';
import { anyIrbNeeded, evaluate, simIrbFlag } from './validator';
import { loadMockData, MOCK_DATA_PATH } from './load';
import { mockServer, saveWorkspaces, workspaceFor } from './server';
import { APPROVAL_SORTS, DRAFT_SORTS, PUBLICATION_SORTS, type ActivityQuery, type PublicationQuery, type PublicationSort, type PublicationView, type ApprovalCheck, type ApprovalQuery, type ApprovalSort, type DraftQuery, type DraftSummary, type Member, type Publication, type PublicationRequest } from '@/api/workspace';
import { listQueryProblem, searchList, within } from './listSearch';
import { searchDraftRows } from './draftSearch';
import { ADS_ROUTES } from './ads';
import { actsAlone, onePerson } from './onePerson';
import { CLIENT_CREATIVE_ROUTES, clientForReview, recordClientDecision, type ClientForReview } from './clientCreatives';
import { META_ROUTES, channelAccountsOf } from './metaAccounts';
import { META_ADS_ROUTES } from './metaAdAccounts';
import { NETWORK_ROUTES } from './networkAccounts';
import { SOCIAL_ACCESS_ROUTES } from './socialAccess';
import { STUDY_ROUTES, studyWire } from './studies';
import { STUDY_ADMIN_ROUTES } from './studyAdmin';
import { POLICY_BUNDLE_RULE_ROUTES, SIM_POLICY_BUNDLE_ID } from './policyBundleRules';
import { ANALYTICS_ROUTES } from './analytics';
import { ANALYTICS_EXPORT_ROUTES } from './analyticsExports';
import { fitForInstagram } from './instagramCopy';
import { coveredAccounts, MAX_APPROVAL_ACCOUNTS, type ApprovalManifestRead, type ApprovalRead, type ChannelAccountRead, type EffectiveApproval } from '@/api/approvals';
import type { PublicationRead } from '@/api/publications';
import { zonedToUtc } from './publishing';
import nrc9 from '@/api/__fixtures__/validations.nrc9.json';
import nrc10VideoModels from '@/api/__fixtures__/videoModels.nrc10.json';
import { formatImage } from './postFormats';

/**
 * Fake Marketing API for simulation mode, following the backend's published
 * contract (NRC-1 / NRC-2). It replaces `fetch` inside api/http.ts, so pages,
 * the Bearer header, 401 → refresh → retry and 403 handling all run exactly as
 * they will against the real API.
 *
 * Add an endpoint: add the data's type to MockData (types.ts), the data to the
 * local, git-ignored mocks/data.ts, then one entry to ROUTES. Answer with the
 * agreed error shape { code, message, request_id, details, retryable }.
 */

interface MockRequest {
  data: MockData;
  user: DummyUser;
  tenantId: string | null;
  ifMatch: string | null;
  idempotencyKey: string | null;
  params: Record<string, string>;
  query: URLSearchParams;
  body: unknown;
}
type Handler = (req: MockRequest) => Response | Promise<Response>;

/** "GET /creatives/:id" style keys; `:name` segments become params. */
// NRC-20 "Policy setup required": tenants listed in NO_ACTIVE_POLICY_TENANTS have none.
const hasActivePolicy = (data: MockData, tenantId: string | null | undefined): boolean =>
  !!tenantId && !(data.NO_ACTIVE_POLICY_TENANTS ?? []).includes(tenantId);


const ROUTES: Record<string, Handler> = {
  /* Meta ads (NRC-52/54): see mocks/ads.ts. */
  ...ADS_ROUTES,
  /* Check an existing post (NRC-40): see mocks/clientCreatives.ts. */
  ...CLIENT_CREATIVE_ROUTES,
  /* Connected Facebook Pages and Instagram accounts and the Meta connect flow (NRC-13): see mocks/metaAccounts.ts. */
  ...META_ROUTES,
  ...NETWORK_ROUTES,
  ...SOCIAL_ACCESS_ROUTES,
  /* Studies, their snapshot history and the draft limits (API main): see mocks/studies.ts. */
  ...STUDY_ROUTES,
  /* Adding, editing and importing studies (API #94, NRC-72): see mocks/studyAdmin.ts. */
  ...STUDY_ADMIN_ROUTES,
  ...POLICY_BUNDLE_RULE_ROUTES,
  ...ANALYTICS_ROUTES,
  /* Dashboards export (API PR #114, NRC-45): see mocks/analyticsExports.ts. */
  ...ANALYTICS_EXPORT_ROUTES,
  /* The ads login and the ad account of a social set (NRC-51, API PR #55): see mocks/metaAdAccounts.ts. */
  ...META_ADS_ROUTES,
  'GET /me': ({ data, user }) => {
    const me: MeWire = {
      sub: user.user_id,
      username: user.id,
      memberships: Object.values(data.TENANTS)
        .filter((t) => user.grants[t.tenant_id])
        .map((t) => ({ tenant_id: t.tenant_id, tenant_name: t.name, roles: user.grants[t.tenant_id].roles, capabilities: user.grants[t.tenant_id].capabilities, ...onePerson(user.grants[t.tenant_id]) })),
    };
    return json(200, me);
  },

  'GET /context': ({ data, user, tenantId }) => {
    const tenant = Object.values(data.TENANTS).find((t) => t.tenant_id === tenantId);
    const grant = tenantId ? user.grants[tenantId] : undefined;
    if (!tenant || !grant) return problem(403, 'FORBIDDEN', 'This account cannot work in that organisation.');
    const ctx: ContextWire = {
      tenant_id: tenant.tenant_id, tenant_name: tenant.name, roles: grant.roles, capabilities: grant.capabilities, ...onePerson(grant),
      studies: (data.STUDIES[tenant.tenant_id] ?? []).map(studyWire),
      languages: data.LANGUAGES,
      post_formats: data.POST_FORMATS.map((f) => ({
        ...f, link_fields: f.link_fields ?? [], refused_fields: f.refused_fields ?? [], ...formatImage(f),
      })),
      call_to_actions: ['learn_more', 'sign_up', 'apply_now', 'contact_us'],
      active_policy: hasActivePolicy(data, tenant.tenant_id) ? {
        policy_bundle_id: SIM_POLICY_BUNDLE_ID, version: data.POLICY_BUNDLE_VERSION, name: 'Placeholder rules (simulation)',
        is_synthetic: true, rule_count: data.VALIDATION_RULES.length,
      } : null,
    };
    return json(200, ctx);
  },

  /** The placeholder rules, in the shape of the real active policy. */
  'GET /policies/active': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    if (!hasActivePolicy(req.data, req.tenantId)) return problem(404, 'NOT_FOUND', 'This organisation has no active policy.');
    const bundle: Schemas['PolicyBundleRead'] = {
      policy_bundle_id: SIM_POLICY_BUNDLE_ID, version: req.data.POLICY_BUNDLE_VERSION, name: 'Placeholder rules (simulation)',
      source_ref: 'simulation', is_synthetic: true, approved_by: 'simulation', approved_at: '2026-11-01T00:00:00Z',
      rules: req.data.VALIDATION_RULES.map((r) => ({
        rule_id: r.rule_id, rule_version: r.rule_version, title: r.explanation, requirement: r.explanation,
        gate: r.gate, severity: r.severity, mandatory: r.mandatory, applies_to: ['brief', 'text'], source: r.source,
      })),
    };
    return json(200, bundle);
  },

  /* ---------- Creatives (NRC-2) ---------- */

  /** Not built in the backend yet; shape to confirm. */
  // Not in the backend contract yet (the real API answers 405). Kept so drafts
  // can be reopened locally; the UI shows "not available yet" on 405/501.
  'GET /creatives': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const list = [...store(req).values()]
      .filter((c) => c.tenant_id === req.tenantId)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map((c) => draftSummary(req, c));
    return json(200, list);
  },

  /** Proposed (docs/contracts/workspace.md): the drafts, filtered, sorted and one page at a time. */
  'POST /creatives/search': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const body = (req.body ?? {}) as Partial<DraftQuery>;
    const bad = listQueryProblem(body, DRAFT_SORTS);
    if (bad) return fieldsProblem([bad]);
    return json(200, searchDraftRows(draftSummaries(req), body as DraftQuery));
  },

  'GET /creatives/:id': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const c = find(req);
    if (!c) return problem(404, 'NOT_FOUND', 'This draft does not exist or is not available to you.');
    // An older version with its own text, image and checks (API #82); left out, the current one.
    const raw = req.query.get('creative_version');
    if (raw === null) return versioned(req, 200, c);
    if (!/^[1-9]\d*$/.test(raw)) return fieldsProblem([{ loc: ['query', 'creative_version'], msg: 'Input should be greater than or equal to 1', type: 'greater_than_equal' }]);
    const n = Number(raw);
    if (n === c.version) return versioned(req, 200, c);
    const saved = c.history?.find((v) => v.version === n);
    return saved ? olderVersion(req, c, saved) : problem(404, 'NOT_FOUND', `This draft has no version ${n}.`);
  },

  'POST /creatives': (req) => {
    const denied = needCreate(req);
    if (denied) return denied;
    const key = req.idempotencyKey;
    if (!key || !/^[A-Za-z0-9_-]{8,128}$/.test(key)) {
      return problem(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Send an Idempotency-Key of 8–128 letters, digits, _ or -.');
    }
    const payload = JSON.stringify(req.body);
    const earlier = mockServer.idempotency.get(`${req.tenantId}:${key}`);
    if (earlier) {
      if (earlier.payload !== payload) return problem(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used for a different request.');
      const same = store(req).get(earlier.id);
      if (same) return versioned(req, 201, same);
    }

    const body = req.body as { study_id?: string; prompt?: string; caption?: string | null; image_text?: string | null; language?: string; channel?: string; post_format?: string };
    const study = (req.data.STUDIES[req.tenantId ?? ''] ?? []).find((s) => s.study_id === body.study_id);
    if (!study) return fieldsProblem([{ loc: ['body', 'study_id'], msg: 'Choose a study you can work on.', type: 'value_error' }]);
    if (study.recruitment_status !== 'recruiting') return problem(409, 'STUDY_CLOSED', `${study.study_title} is closed. Choose a recruiting study.`);
    const errs = [
      ...checkSetup(req.data, body),
      ...checkText(body.prompt, body.caption, 'prompt'),
      ...checkImageText(body.image_text),
    ];
    if (errs.length) return fieldsProblem(errs);
    if (writeFails()) return problem(503, 'TEMPORARILY_UNAVAILABLE', 'The draft could not be saved. Try again.', true);

    const now = new Date().toISOString();
    const c: MockCreative = {
      tenant_id: req.tenantId!, id: `sim-cr-${crypto.randomUUID().slice(0, 8)}`, version: 1,
      study_id: study.study_id, study_snapshot_id: study.snapshot_id, study_snapshot_version: study.version,
      language: body.language as MockCreative['language'], channel: body.channel as MockCreative['channel'], post_format: body.post_format as MockCreative['post_format'],
      original_prompt: body.prompt!, current_prompt: body.prompt!, caption: body.caption ?? null, image_text: body.image_text?.trim() ? body.image_text : null,
      created_by: req.user.user_id, asset_id: null, created_at: now, updated_at: now,
      validation_runs: [],
    };
    store(req).set(c.id, c);
    mockServer.idempotency.set(`${req.tenantId}:${key}`, { payload, id: c.id });
    mockServer.saveCreatives();
    return versioned(req, 201, c, { Location: `${API_PREFIX}/creatives/${c.id}` });
  },

  'PATCH /creatives/:id': (req) => {
    const denied = needCreate(req);
    if (denied) return denied;
    const c = find(req);
    if (!c) return problem(404, 'NOT_FOUND', 'This draft does not exist or is not available to you.');
    const study = (req.data.STUDIES[c.tenant_id] ?? []).find((s) => s.study_id === c.study_id);
    if (study?.recruitment_status !== 'recruiting') return problem(409, 'STUDY_CLOSED', 'The study is closed. This draft is read-only history.');
    if (!req.ifMatch) return problem(428, 'PRECONDITION_REQUIRED', 'Send the version you edited (If-Match).');
    if (req.ifMatch !== etagOf(c)) {
      return problem(412, 'VERSION_CONFLICT', 'Someone saved a newer version of this draft.', false, { current_version: c.version });
    }
    const body = req.body as { current_prompt?: string; caption?: string | null; image_text?: string | null };
    const prompt = body.current_prompt ?? c.current_prompt;
    const caption = 'caption' in body ? body.caption ?? null : c.caption;
    // Dinesh's NRC-2: left out keeps the words, null clears them, and a change makes a new version.
    const imageText = 'image_text' in body ? (body.image_text?.trim() ? body.image_text : null) : c.image_text ?? null;
    const errs = [...checkText(prompt, caption, 'current_prompt'), ...checkImageText(imageText)];
    if (errs.length) return fieldsProblem(errs);
    if (writeFails()) return problem(503, 'TEMPORARILY_UNAVAILABLE', 'The draft could not be saved. Try again.', true);
    if (prompt !== c.current_prompt || caption !== c.caption || imageText !== (c.image_text ?? null)) applyEdit(c, prompt, caption, imageText);
    return versioned(req, 200, c);
  },

  /**
   * Use an uploaded image on an Instagram feed draft (API main, app/services/creative_media.py):
   * the upload is made once into an Instagram-ready JPEG (the fake keeps only its size) that
   * becomes the image of the draft's current version. No new version is made.
   */
  'POST /creatives/:id/media': (req) => {
    const denied = needCreate(req);
    if (denied) return denied;
    const key = req.idempotencyKey;
    if (!key || !/^[A-Za-z0-9_-]{8,128}$/.test(key)) {
      return problem(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Send an Idempotency-Key of 8–128 letters, digits, _ or -.');
    }
    const c = find(req);
    if (!c) return problem(404, 'NOT_FOUND', 'Creative not found.');
    if (!req.ifMatch) return problem(428, 'PRECONDITION_REQUIRED', 'Send the version you edited (If-Match).');
    const assetId = (req.body as { asset_id?: unknown } | undefined)?.asset_id;
    if (typeof assetId !== 'string') return fieldsProblem([{ loc: ['body', 'asset_id'], msg: 'Choose an uploaded image.', type: 'missing' }]);
    const payload = JSON.stringify({ c: c.id, v: req.ifMatch, a: assetId });
    const earlier = attachReplays.get(`${req.tenantId}:${key}`);
    if (earlier) {
      if (earlier.payload !== payload) return problem(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used for a different request.');
      return json(201, earlier.result);
    }
    if (req.ifMatch !== etagOf(c)) return problem(412, 'VERSION_CONFLICT', 'Someone saved a newer version of this draft.', false, { current_version: c.version });
    if (c.post_format === 'text') {
      return problem(409, 'MEDIA_ATTACH_NOT_SUPPORTED', 'A text post has no image.', false, { channel: c.channel, post_format: c.post_format });
    }
    if (c.channel !== 'instagram' || c.post_format !== 'feed_image') {
      return problem(409, 'MEDIA_ATTACH_NOT_SUPPORTED', 'Uploaded images can be attached to Instagram feed posts only.', false, { channel: c.channel, post_format: c.post_format });
    }
    const source = readyUploads(req).map((u) => uploadAsset(req, u))
      .find((a) => a.asset_id === assetId && a.study_id === c.study_id && a.mime_type.startsWith('image/'));
    if (!source) return problem(404, 'NOT_FOUND', "Uploaded image not found in this creative's study.");
    if (archivedAssets.has(`${req.tenantId}:${source.asset_id}`)) return problem(409, 'ASSET_ARCHIVED', 'This file was removed from the library. Restore it to use it again.');
    const fit = fitForInstagram(source.width_px, source.height_px);
    if (fit === 'MEDIA_TOO_SMALL') {
      return problem(422, 'MEDIA_NOT_CONVERTIBLE', 'The image is too small to enlarge for this post: it needs to be at least 80 px wide', false, { reason: 'MEDIA_TOO_SMALL' });
    }
    const copy: MockAsset = {
      tenant_id: c.tenant_id, asset_id: `sim-conv-${crypto.randomUUID().slice(0, 8)}`, creative_id: c.id, origin: 'converted',
      study_id: source.study_id, name: source.name, mime_type: 'image/jpeg', width_px: fit.width, height_px: fit.height,
      size_bytes: Math.round(fit.width * fit.height * 0.3), checksum_sha256: '0'.repeat(64), provider: null, model: null, created_at: new Date().toISOString(),
    };
    convertedAssets.set(`${c.tenant_id}:${copy.asset_id}`, copy);
    c.asset_id = copy.asset_id;
    mockServer.saveCreatives();
    const result: Schemas['AttachedMedia'] = {
      creative_id: c.id, creative_version: c.version, asset_id: copy.asset_id, source_asset_id: source.asset_id, mime_type: 'image/jpeg',
      width_px: fit.width, height_px: fit.height, size_bytes: copy.size_bytes, checksum_sha256: copy.checksum_sha256,
      source_mime_type: source.mime_type, source_width_px: source.width_px, source_height_px: source.height_px, jpeg_quality: 90,
      adjustments: fit.adjustments,
    };
    attachReplays.set(`${req.tenantId}:${key}`, { payload, result });
    return json(201, result, { Location: `${API_PREFIX}/assets/${copy.asset_id}` });
  },

  /** The image list of a version (NRC-32, API PR #100); empty (revision 0) for a single-image post. */
  'GET /creatives/:id/media-items': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const c = find(req);
    if (!c) return problem(404, 'NOT_FOUND', 'Creative not found.');
    const asked = req.query.get('version');
    const version = asked ? Number(asked) : c.version;
    if (!Number.isInteger(version) || version < 1 || version > c.version) return problem(404, 'NOT_FOUND', 'Creative version not found.');
    return json(200, mediaListOf(c, version));
  },

  /**
   * Sets the images of the current version, in order (API PR #100, creative_media_items.set_media_items):
   * 2 to 10 of its own images or, on Facebook, uploads of its study. The same list changes nothing.
   */
  'PUT /creatives/:id/media-items': (req) => {
    const denied = needCreate(req);
    if (denied) return denied;
    const c = find(req);
    if (!c) return problem(404, 'NOT_FOUND', 'Creative not found.');
    if (!req.ifMatch) return problem(428, 'PRECONDITION_REQUIRED', 'Send the version you edited (If-Match).');
    if (req.ifMatch !== etagOf(c)) return problem(412, 'VERSION_CONFLICT', 'Someone saved a newer version of this draft.', false, { current_version: c.version });
    const ids = (req.body as { asset_ids?: unknown } | undefined)?.asset_ids;
    if (!Array.isArray(ids) || ids.some((x) => typeof x !== 'string')) return fieldsProblem([{ loc: ['body', 'asset_ids'], msg: 'Send the images in order.', type: 'missing' }]);
    if (new Set(ids).size !== ids.length) return fieldsProblem([{ loc: ['body', 'asset_ids'], msg: 'An image is listed twice.', type: 'value_error' }]);
    if (!['facebook', 'instagram'].includes(c.channel) || c.post_format !== 'feed_image') {
      return problem(409, 'MEDIA_ITEMS_NOT_SUPPORTED', "These images can't be one post on this version's network.", false, { reason: 'POST_FORMAT', channel: c.channel, post_format: c.post_format });
    }
    if (ids.length < 2 || ids.length > 10) {
      return problem(409, 'MEDIA_ITEMS_NOT_SUPPORTED', "These images can't be one post on this version's network.", false, { reason: 'MEDIA_ITEM_COUNT', count: ids.length, min_items: 2, max_items: 10 });
    }
    if (ids.some((id) => archivedAssets.has(`${req.tenantId}:${id}`))) return problem(409, 'ASSET_ARCHIVED', 'An image was removed from the library.');
    const listable = new Set(mediaLibrary(req).filter((m) => ((m.origin === 'generated' || m.origin === 'converted') && m.creative_id === c.id && m.creative_version === c.version)
      || (c.channel === 'facebook' && m.origin === 'uploaded' && 'study_id' in m && m.study_id === c.study_id)).map((m) => m.asset_id));
    const missing = (ids as string[]).filter((id) => !listable.has(id));
    if (missing.length) return problem(404, 'NOT_FOUND', "An image this version can't list.", false, { asset_ids: missing });
    const now = mediaListOf(c);
    if (now.asset_ids.join() === ids.join()) return json(200, now);
    const next = { creative_id: c.id, creative_version: c.version, revision: now.revision + 1, asset_ids: [...ids as string[]], set_by: req.user.user_id, set_at: new Date().toISOString() };
    mockServer.mediaItems.set(mediaListKey(c), next);
    return json(200, next);
  },

  'GET /creatives/:id/versions': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const c = find(req);
    if (!c) return problem(404, 'NOT_FOUND', 'This draft does not exist or is not available to you.');
    // The author's display name is looked up when read, like the API does.
    const all = [versionOf(c), ...[...(c.history ?? [])].reverse()].map((v) => ({ ...v, created_by_name: displayName(req, v.created_by) }));
    const cursor = req.query.get('cursor');
    const limit = Math.max(1, Math.min(100, Number(req.query.get('limit') ?? 20)));
    const older = cursor ? all.filter((v) => v.version < Number(cursor)) : all;
    const items = older.slice(0, limit);
    return json(200, { items, next_cursor: older.length > limit ? items[items.length - 1].version : null });
  },

  /* ---------- Validation (NRC-7 / NRC-19) ---------- */

  'POST /validations': (req) => {
    const denied = needCap(req, 'validation:run');
    if (denied) return denied;
    const key = req.idempotencyKey;
    if (!key || !/^[A-Za-z0-9_-]{8,128}$/.test(key)) {
      return fieldsProblem([{ loc: ['header', 'Idempotency-Key'], msg: 'Send an Idempotency-Key of 8 to 128 letters, digits, _ or -.', type: 'missing' }]);
    }
    const body = req.body as { creative_id?: string; creative_version?: number; input_kind?: string; asset_id?: string | null };
    const payload = JSON.stringify(body);
    const earlier = mockServer.idempotency.get(`${req.tenantId}:val:${key}`);
    if (earlier) {
      if (earlier.payload !== payload) return problem(409, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used with a different request.');
      const prior = mockServer.runs(req.data.VALIDATION_RUNS).get(earlier.id)!;
      return json(202, { job_id: prior.final.job_id, validation_run_id: prior.final.validation_run_id, state: 'QUEUED' });
    }
    const c = store(req).get(body.creative_id ?? '');
    if (c?.tenant_id !== req.tenantId) return problem(404, 'NOT_FOUND', 'This draft does not exist or is not available to you.');
    if (body.input_kind !== 'brief' && body.input_kind !== 'text' && body.input_kind !== 'image' && body.input_kind !== 'video') {
      return fieldsProblem([{ loc: ['body', 'input_kind'], msg: "Input should be 'brief', 'text', 'image' or 'video'", type: 'enum' }]);
    }
    if (body.creative_version !== c.version) {
      return problem(409, 'VERSION_CONFLICT', 'The creative changed since you loaded it. Reload and validate the latest version.', false, { current_version: c.version });
    }
    const study = (req.data.STUDIES[c.tenant_id] ?? []).find((st) => st.study_id === c.study_id);
    if (study?.recruitment_status !== 'recruiting') return problem(409, 'STUDY_CLOSED', 'The study is closed.');

    const inputKind = body.input_kind;
    if (inputKind === 'image' && !findAsset(req, body.asset_id ?? '')) {
      return fieldsProblem([{ loc: ['body', 'asset_id'], msg: 'Send the asset_id of an image of this draft.', type: 'value_error' }]);
    }
    // NRC-9 (Firoz's branch): a video of the draft's study; a 404 for one that is not, as the API does.
    if (inputKind === 'video' && !body.asset_id) {
      return fieldsProblem([{ loc: ['body', 'asset_id'], msg: 'Send the asset_id of a video of this study.', type: 'missing' }]);
    }
    const run = makeRun(req, c, inputKind, body.asset_id ?? null);
    const id = run.final.validation_run_id;
    mockServer.idempotency.set(`${req.tenantId}:val:${key}`, { payload, id });
    return json(202, { job_id: run.final.job_id, validation_run_id: id, state: 'QUEUED' });
  },

  /**
   * One-click text validation (NRC-7 text sets, Firoz's unmerged branch): one
   * run for the brief, one for the caption and one for the words on the image
   * (`image_text`, a frontend proposal: no backend branch checks them yet),
   * read together. A part the version does not have is listed as not provided. Clicking again while the same
   * version is still being checked answers with the same set.
   */
  'POST /validations/text-sets': (req) => {
    const denied = needCap(req, 'validation:run');
    if (denied) return denied;
    const key = req.idempotencyKey;
    if (!key || !/^[A-Za-z0-9_-]{8,128}$/.test(key)) {
      return fieldsProblem([{ loc: ['header', 'Idempotency-Key'], msg: 'Send an Idempotency-Key of 8 to 128 letters, digits, _ or -.', type: 'missing' }]);
    }
    const body = req.body as { creative_id?: string; creative_version?: number };
    const payload = JSON.stringify(body);
    const sets = mockServer.textSets();
    const earlier = mockServer.idempotency.get(`${req.tenantId}:textset:${key}`);
    if (earlier) {
      if (earlier.payload !== payload) return problem(409, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used with a different request.');
      return json(202, textSetAccepted(req, sets.get(earlier.id)!));
    }
    const c = store(req).get(body.creative_id ?? '');
    if (c?.tenant_id !== req.tenantId) return problem(404, 'NOT_FOUND', 'This draft does not exist or is not available to you.');
    if (body.creative_version !== c.version) {
      return problem(409, 'VERSION_CONFLICT', 'The creative changed since you loaded it. Reload and validate the latest version.', false, { current_version: c.version });
    }
    const study = (req.data.STUDIES[c.tenant_id] ?? []).find((st) => st.study_id === c.study_id);
    if (study?.recruitment_status !== 'recruiting') return problem(409, 'STUDY_CLOSED', 'The study is closed.');

    // The same version still being checked: the same set, so a second click starts nothing new.
    const running = [...sets.values()].find((t) => t.tenant_id === req.tenantId && t.creative_id === c.id && t.creative_version === c.version
      && t.runs.some((r) => Date.now() - (mockServer.runs(req.data.VALIDATION_RUNS).get(r.validation_run_id)?.started_ms ?? 0) < RUNNING_MS));
    const set: MockTextSet = running ?? {
      text_set_id: crypto.randomUUID(), tenant_id: c.tenant_id, creative_id: c.id, creative_version: c.version,
      runs: [], not_provided: [],
    };
    if (!running) {
      for (const kind of ['brief', 'image_text', 'text'] as const) {
        const given = textOfKind(c, kind).trim() !== '';
        if (given) set.runs.push({ input_kind: kind, validation_run_id: makeRun(req, c, kind, null).final.validation_run_id });
        else set.not_provided.push(kind);
      }
      sets.set(set.text_set_id, set);
      mockServer.saveTextSets();
    }
    mockServer.idempotency.set(`${req.tenantId}:textset:${key}`, { payload, id: set.text_set_id });
    return json(202, textSetAccepted(req, set));
  },

  'GET /validations/text-sets/:id': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const set = mockServer.textSets().get(req.params.id);
    const c = set?.tenant_id === req.tenantId ? store(req).get(set.creative_id) : undefined;
    if (!set || !c) return problem(404, 'NOT_FOUND', 'This text validation does not exist or is not available to you.');
    return json(200, readTextSet(req, set, c));
  },

  'GET /validations/:id': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const run = mockServer.runs(req.data.VALIDATION_RUNS).get(req.params.id);
    const c = run?.tenant_id === req.tenantId ? store(req).get(run.creative_id) : undefined;
    if (!run || !c) return problem(404, 'NOT_FOUND', 'This validation run does not exist or is not available to you.');
    return json(200, readRun(run, c));
  },

  /**
   * NRC-5: the placeholder rules a finished brief or caption run was checked
   * against, each with its placeholder source text. A run that did not finish,
   * or an image run, stored none.
   */
  'GET /validations/:id/context': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const run = mockServer.runs(req.data.VALIDATION_RUNS).get(req.params.id);
    const c = run?.tenant_id === req.tenantId ? store(req).get(run.creative_id) : undefined;
    if (!run || !c) return problem(404, 'NOT_FOUND', 'This validation run does not exist or is not available to you.');
    const read = readRun(run, c);
    if (read.state !== 'SUCCEEDED' || read.input_kind === 'image' || read.input_kind === 'video') {
      return problem(404, 'CONTEXT_NOT_AVAILABLE', 'No policy context was stored for this validation run.');
    }
    const rules = req.data.VALIDATION_RULES;
    const selected = (mandatory: boolean): ValidationContext['required_rules'] => rules.filter((r) => r.mandatory === mandatory).map((r) => ({
      rule_id: r.rule_id, rule_version: r.rule_version, node_key: r.rule_id, mandatory: r.mandatory,
      // The fake validator only matches phrases and counts words: code, never a model.
      check_type: 'deterministic', gate: r.gate, severity: r.severity, unresolved: [],
    }));
    const context: ValidationContext = {
      validation_run_id: read.validation_run_id, manifest_sha256: null,
      policy_bundle_id: SIM_POLICY_BUNDLE_ID, policy_bundle_version: req.data.POLICY_BUNDLE_VERSION, is_synthetic: true,
      study_snapshot_id: c.study_snapshot_id, study_snapshot_version: read.study_snapshot_version,
      // The contract's context knows no image_text yet: words on the image are read like a caption.
      input_kind: read.input_kind === 'image_text' ? 'text' : read.input_kind, channel: c.channel, post_format: c.post_format, language: c.language,
      audience: null, jurisdiction: null, evaluated_at: read.evaluated_at ?? new Date(run.started_ms).toISOString(),
      retrieval_mode: 'lexical_only', embedding_model_id: null, statements: [{ span: null }],
      required_rules: selected(true), optional_rules: selected(false),
      evidence: rules.map((r) => ({
        node_key: `CL-${r.rule_id}`, node_type: 'CLAUSE', language: 'en', excerpt: r.source.excerpt ?? '[Placeholder clause text]',
        clause_ref: r.source.clause, paths: [[r.rule_id, 'supported_by', `CL-${r.rule_id}`]], matches: [],
      })),
      exceptions: [], superseded: [],
      // True of the simulation: it searches by words only.
      missing_context: [{ code: 'SEMANTIC_SEARCH_SKIPPED', rule_id: null, detail: null }],
    };
    return json(200, context);
  },

  'POST /__sim/next-image-low-ocr': () => {
    mockServer.nextImageLowOcr = true;
    return json(200, { ok: true });
  },

  'POST /__sim/next-image-regions': () => {
    mockServer.nextImageRegions = true;
    return json(200, { ok: true });
  },

  'POST /__sim/hide-channel-accounts': (req) => {
    mockServer.hideChannelAccounts = (req.body as { on?: unknown } | undefined)?.on === true;
    return json(200, { ok: true });
  },

  'POST /__sim/ad-account-payment': (req) => {
    const mode = (req.body as { mode?: unknown } | undefined)?.mode;
    mockServer.adAccountPayment = mode === 'OK' || mode === 'NEAR_CAP' || mode === 'PAYMENT_FAILED' ? mode : null;
    return json(200, { ok: true });
  },

  'POST /__sim/fail-next-validation': (req) => {
    const mode = (req.body as { mode?: string } | undefined)?.mode;
    mockServer.nextValidationFailure = mode === 'extraction' ? 'extraction' : 'timeout';
    return json(200, { ok: true });
  },

  /* ---------- Images and export (NRC-23) ---------- */

  'GET /assets/:id': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const next = mockServer.nextImageLinks.shift();
    const a = findAsset(req, req.params.id);
    // Another organisation's image is answered exactly like a missing one.
    if (!a || next === 'other-organisation') return problem(404, 'NOT_FOUND', 'This image does not exist or is not available to you.');
    if (next === 'unavailable') return problem(503, 'STORAGE_UNAVAILABLE', 'Image storage is temporarily unavailable. Try again.', true);
    return json(200, next === 'expired' ? { ...assetRead(a), download_url: EXPIRED_IMAGE_LINK } : assetRead(a));
  },

  /** expired: a link the browser cannot load; expired-twice: the renewed one too; unavailable: expired, then storage 503s. */
  'POST /__sim/next-image-link': (req) => {
    const mode = (req.body as { mode?: string } | undefined)?.mode;
    mockServer.nextImageLinks = mode === 'expired' ? ['expired']
      : mode === 'expired-twice' ? ['expired', 'expired']
        // The link expires and storage is down while renewing it; the client retries a 503 twice, so all three tries fail.
        : mode === 'unavailable' ? ['expired', 'unavailable', 'unavailable', 'unavailable']
          : mode === 'other-organisation' ? ['other-organisation']
            : [];
    return json(200, { ok: true });
  },

  /* ---------- Image generation (placeholder pictures only) ---------- */

  'GET /generation-models': (req) => {
    const denied = needCap(req, 'creative:read');
    return denied ?? json(200, { items: req.data.GENERATION_MODELS ?? [] });
  },

  /** NRC-10 (Firoz's API PR #108, not merged): the PR's own sample list, synthetic but for the model names and prices. */
  'GET /video-models': (req) => {
    const denied = needCap(req, 'creative:read');
    return denied ?? json(200, nrc10VideoModels.video_models.body);
  },

  'GET /creatives/:id/generation-eligibility': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const c = find(req);
    return c ? json(200, eligibilityOf(req, c)) : problem(404, 'NOT_FOUND', 'This draft does not exist or is not available to you.');
  },

  'POST /creative-jobs': (req) => {
    const denied = needCap(req, 'generation:run');
    if (denied) return denied;
    const key = req.idempotencyKey;
    if (!key || !/^[A-Za-z0-9_-]{8,128}$/.test(key)) {
      return fieldsProblem([{ loc: ['header', 'Idempotency-Key'], msg: 'Send an Idempotency-Key of 8 to 128 letters, digits, _ or -.', type: 'missing' }]);
    }
    const body = req.body as { creative_id?: string; creative_version?: number; kind?: string };
    const payload = JSON.stringify(body);
    const earlier = mockServer.idempotency.get(`${req.tenantId}:job:${key}`);
    if (earlier) {
      if (earlier.payload !== payload) return problem(409, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used with a different request.');
      return json(202, { job_id: earlier.id, state: 'QUEUED' }, { 'Idempotent-Replayed': 'true' });
    }
    const c = store(req).get(body.creative_id ?? '');
    if (c?.tenant_id !== req.tenantId) return problem(404, 'NOT_FOUND', 'This draft does not exist or is not available to you.');
    // API #95 (NRC-14): a Facebook text post has no image to generate.
    if (c.post_format === 'text') return problem(409, 'GENERATION_NOT_ELIGIBLE', 'A text post has no image to generate.', false, { reason: 'FORMAT_NOT_ALLOWED' });
    const e = eligibilityOf(req, c, body.creative_version);
    if (!e.eligible) return problem(409, 'GENERATION_NOT_ELIGIBLE', e.message, false, { reason: e.reason });
    if (body.kind === 'video_generation') return startVideoJob(req, c, key, payload);
    // API main: only `model` is taken (extra fields such as image_text are refused). The model must
    // be enabled; a text-in-image model needs the version's saved words; the brief (plus those
    // words, for that model) must fit the model's limit.
    const choice = req.body as { model?: string; image_text?: unknown };
    if ('image_text' in choice) return fieldsProblem([{ loc: ['body', 'image_text'], msg: 'Extra inputs are not permitted', type: 'extra_forbidden' }]);
    const models = req.data.GENERATION_MODELS ?? [];
    if (models.length) {
      const model = choice.model ? models.find((m) => m.model === choice.model) : models.find((m) => m.is_default);
      const invalid = (reason: string, extra: Record<string, unknown> = {}) =>
        problem(422, 'GENERATION_REQUEST_INVALID', 'The generation request is not valid for this model.', false, { reason, ...extra });
      if (!model) return invalid('MODEL_NOT_ENABLED');
      if (model.text_in_image && !c.image_text?.trim()) return invalid('IMAGE_TEXT_REQUIRED');
      const used = codePoints(c.current_prompt) + (model.text_in_image ? codePoints(c.image_text ?? '') : 0);
      if (used > model.max_brief_chars) return invalid('BRIEF_TOO_LONG', { max_brief_chars: model.max_brief_chars });
    }
    const format = req.data.POST_FORMATS.find((f) => f.channel === c.channel && f.post_format === c.post_format);
    // A UUID like the API's: the web app refuses any other job id in a path (NRC-21).
    const id = crypto.randomUUID();
    const suffix = id.slice(0, 8);
    const job: MockJob = {
      job_id: id, tenant_id: c.tenant_id, creative_id: c.id, creative_version: c.version, started_ms: Date.now(),
      asset: {
        tenant_id: c.tenant_id, asset_id: `sim-asset-${suffix}`, creative_id: c.id, origin: 'generated', mime_type: 'image/svg+xml',
        width_px: format?.width_px ?? 1080, height_px: format?.height_px ?? 1080, size_bytes: 600,
        checksum_sha256: suffix.padEnd(64, '0'), provider: 'simulation', model: 'placeholder',
        created_at: new Date(Date.now() + JOB_DONE_MS).toISOString(),
      },
    };
    mockServer.jobs().set(id, job);
    mockServer.saveJobs();
    mockServer.idempotency.set(`${req.tenantId}:job:${key}`, { payload, id });
    return json(202, { job_id: id, state: 'QUEUED' });
  },

  'GET /jobs/:id': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const job = mockServer.jobs().get(req.params.id);
    if (job?.tenant_id !== req.tenantId) return problem(404, 'NOT_FOUND', 'This job does not exist or is not available to you.');
    const read = readJob(job);
    // The finished picture becomes the draft's image once, when the job ends (a video does not: posts are image formats until the API says how a clip joins one). One image per post (NRC-18):
    // an uploaded image picked after that replaces it, and later reads of the job never put it back.
    const c = store(req).get(job.creative_id);
    if (read.state === 'SUCCEEDED' && job.kind !== 'video_generation' && !job.applied) {
      job.applied = true;
      mockServer.saveJobs();
      if (c?.version === job.creative_version) {
        c.asset_id = job.asset.asset_id;
        mockServer.saveCreatives();
      }
    }
    return json(200, read);
  },

  'POST /jobs/:id/cancel': (req) => {
    const denied = needCap(req, 'generation:run');
    if (denied) return denied;
    const job = mockServer.jobs().get(req.params.id);
    if (job?.tenant_id !== req.tenantId) return problem(404, 'NOT_FOUND', 'This job does not exist or is not available to you.');
    // As the API: a finished job cannot be stopped; asking twice is harmless.
    const now = readJob(job);
    if (now.state === 'SUCCEEDED' || now.state === 'FAILED') {
      return problem(409, 'JOB_NOT_CANCELLABLE', 'This job has already finished.', false, { state: now.state });
    }
    if (job.cancel_requested_ms === undefined) {
      job.cancel_requested_ms = Date.now();
      mockServer.saveJobs();
    }
    return json(202, readJob(job));
  },

  'GET /creatives/:id/export': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const c = find(req);
    if (!c) return problem(404, 'NOT_FOUND', 'This draft does not exist or is not available to you.');
    const a = c.asset_id ? findAsset(req, c.asset_id) : undefined;
    if (!a) return problem(409, 'EXPORT_NOT_READY', 'Generate an image for the current version before exporting.');
    const latest = runsFor(req, c)[0];
    const full = latest ? readRun(latest, c) : null;
    return json(200, {
      status: 'DRAFT', creative_id: c.id, creative_version: c.version, caption: c.caption, image: assetRead(a),
      study_snapshot_version: c.study_snapshot_version,
      policy_bundle_version: full?.policy_bundle_version ?? null,
      latest_validation: full ? summaryOf(full) : null,
      exported_at: new Date().toISOString(),
    });
  },

  /* ---------- Workspace sections (proposed contracts, src/api/workspace.ts) ---------- */

  'GET /activity': (req) => {
    const denied = needCap(req, 'creative:read');
    return denied ?? json(200, ws(req).activity);
  },

  /** Proposed (docs/contracts/workspace.md, 3 Dec 2026): the activity, searched and one page at a time. */
  'POST /activity/search': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const body = (req.body ?? {}) as Partial<ActivityQuery>;
    const bad = listQueryProblem(body, ['at']);
    if (bad) return fieldsProblem([bad]);
    const q = body as ActivityQuery;
    const { counts: _counts, ...page } = searchList(ws(req).activity, q, {
      id: (a) => a.id,
      text: (a) => `${a.actor} ${a.action} ${a.target}`,
      keep: (a) => within(a.at, q.from, q.to),
      sortValue: (a) => a.at,
    });
    return json(200, page);
  },

  'GET /media': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const kind = req.query.get('kind');
    const items = mediaLibrary(req).filter((m) => !kind || m.kind === kind);
    const cursor = req.query.get('cursor');
    const limit = Math.max(1, Math.min(50, Number(req.query.get('limit') ?? 20)));
    const older = cursor ? items.filter((m) => m.created_at < cursor) : items;
    const page = older.slice(0, limit);
    return json(200, { items: page, next_cursor: older.length > limit ? page[page.length - 1].created_at : null });
  },

  /* ---------- Picture uploads (NRC-18 on Firoz's NRC-3, api/uploads.ts) ---------- */

  'GET /assets/upload-limits': (req) => {
    const denied = needCap(req, 'creative:read');
    return denied ?? json(200, SIM_UPLOAD_LIMITS);
  },

  'POST /assets/uploads': (req) => {
    const denied = needCap(req, 'creative:write');
    if (denied) return denied;
    const key = req.idempotencyKey;
    if (!key || !/^[A-Za-z0-9_-]{8,128}$/.test(key)) {
      return fieldsProblem([{ loc: ['header', 'Idempotency-Key'], msg: 'Send an Idempotency-Key of 8 to 128 letters, digits, _ or -.', type: 'missing' }]);
    }
    const body = (req.body ?? {}) as Partial<Schemas['UploadCreate']>;
    const payload = JSON.stringify(body);
    const uploads = mediaUploads(req);
    const earlier = mockServer.idempotency.get(`${req.tenantId}:upload:${key}`);
    if (earlier) {
      if (earlier.payload !== payload) return problem(409, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used with a different request.');
      const same = uploads.find((u) => u.asset_id === earlier.id);
      if (same) return json(201, uploadRead(same, same.status === 'PENDING_UPLOAD' || same.status === 'EXPIRED'));
    }
    if (!(req.data.STUDIES[req.tenantId ?? ''] ?? []).some((s) => s.study_id === body.study_id)) return problem(404, 'NOT_FOUND', 'Study not found.');
    const video = (SIM_UPLOAD_LIMITS.video_types ?? []).includes(body.mime_type ?? '');
    if (!video && !SIM_UPLOAD_LIMITS.image_types.includes(body.mime_type ?? '')) {
      return problem(422, 'UPLOAD_NOT_ACCEPTED', 'This file type is not accepted.', false, { field: 'mime_type', accepted: [...SIM_UPLOAD_LIMITS.image_types, ...(SIM_UPLOAD_LIMITS.video_types ?? [])] });
    }
    const most = video ? SIM_UPLOAD_LIMITS.video_max_bytes ?? 0 : SIM_UPLOAD_LIMITS.image_max_bytes;
    if ((body.size_bytes ?? 0) > most) {
      return problem(422, 'UPLOAD_NOT_ACCEPTED', 'This file is larger than the upload limit.', false, { field: 'size_bytes', max_bytes: most });
    }
    const errs: FieldError[] = [];
    if (!body.name?.trim()) errs.push({ loc: ['body', 'name'], msg: 'must not be blank', type: 'value_error' });
    if (!/^[0-9a-f]{64}$/.test(body.checksum_sha256 ?? '')) errs.push({ loc: ['body', 'checksum_sha256'], msg: 'String should match pattern', type: 'string_pattern_mismatch' });
    if (!body.authorization) errs.push({ loc: ['body', 'authorization'], msg: 'Field required', type: 'missing' });
    if (errs.length || !body.authorization || !body.name || !body.study_id || !body.mime_type || !body.checksum_sha256) return fieldsProblem(errs);
    const auth = body.authorization;
    const upload: MockMediaUpload = {
      asset_id: crypto.randomUUID(), study_id: body.study_id, creative_id: body.creative_id ?? null, purpose: 'creative_media', status: 'PENDING_UPLOAD', reason: null,
      name: body.name.trim(), mime_type: body.mime_type, size_bytes: body.size_bytes ?? 0, checksum_sha256: body.checksum_sha256,
      width_px: null, height_px: null, scan: null,
      authorization: {
        identifiable_person: auth.identifiable_person, usage_authorization_ref: auth.usage_authorization_ref ?? null,
        permitted_channels: auth.permitted_channels ?? [], expires_at: auth.expires_at ?? null, status: 'MISSING',
      },
      created_by: req.user.user_id, created_at: new Date().toISOString(), completed_at: null,
    };
    uploads.unshift(upload);
    mockServer.idempotency.set(`${req.tenantId}:upload:${key}`, { payload, id: upload.asset_id });
    saveWorkspaces();
    return json(201, uploadRead(upload, true));
  },

  'POST /assets/:id/upload-url': (req) => withMediaUpload(req, 'creative:write', (u) => {
    if (u.status !== 'PENDING_UPLOAD' && u.status !== 'EXPIRED') return problem(409, 'UPLOAD_NOT_PENDING', 'This upload is no longer waiting for its file.', false, { status: u.status });
    u.status = 'PENDING_UPLOAD';
    saveWorkspaces();
    return json(200, uploadRead(u, true));
  }),

  'POST /assets/:id/complete': (req) => withMediaUpload(req, 'creative:write', (u) => {
    if (u.status === 'PENDING_UPLOAD' || u.status === 'EXPIRED') {
      if (!simStored.has(u.asset_id)) return problem(409, 'UPLOAD_NOT_RECEIVED', 'The file has not been received yet. Upload it, then complete again.', true);
      Object.assign(u, { status: 'QUARANTINED', completed_at: new Date().toISOString() });
      saveWorkspaces();
    }
    return json(202, uploadRead(u));
  }),

  // Simulation: inspection moves one step on each look (held, then scanning, then ready).
  'GET /assets/uploads/:id': (req) => withMediaUpload(req, 'creative:read', (u) => {
    inspectStep(u);
    return json(200, uploadRead(u));
  }),

  'GET /assets/uploads': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const limit = Number(req.query.get('limit') ?? 20);
    if (limit > 50) return tooBig();
    const list = mediaUploads(req);
    list.forEach(inspectStep);
    return json(200, { items: list.slice(0, Math.max(1, limit)).map((u) => uploadRead(u)), next_cursor: null });
  },

  // Soft delete, as API main (NRC-3): hidden from GET /media, nothing deleted, restore brings it back.
  'POST /assets/:id/archive': (req) => {
    const denied = needCap(req, 'media:archive');
    if (denied) return denied;
    const file = libraryFile(req, req.params.id);
    if (!file) return problem(404, 'NOT_FOUND', 'Asset not found.');
    if (file.created_by !== req.user.user_id && !isAdmin(req)) return problem(403, 'FORBIDDEN', 'Only the person who added this file or an admin can do this.');
    const key = `${req.tenantId}:${file.asset_id}`;
    if (!archivedAssets.has(key)) {
      const users = [...store(req).values()].filter((c) => c.tenant_id === req.tenantId && c.asset_id === file.asset_id).map((c) => c.id);
      if (users.length) return problem(409, 'ASSET_IN_USE', 'A draft still uses this file as its image.', false, { creatives: users });
      const reason = (req.body as { reason?: string | null } | null)?.reason ?? null;
      archivedAssets.set(key, { archived_at: new Date().toISOString(), archived_by: req.user.user_id, reason });
    }
    return json(200, { asset_id: file.asset_id, archived: archivedAssets.get(key) ?? null });
  },
  'POST /assets/:id/restore': (req) => {
    const denied = needCap(req, 'media:archive');
    if (denied) return denied;
    const file = libraryFile(req, req.params.id);
    if (!file) return problem(404, 'NOT_FOUND', 'Asset not found.');
    if (file.created_by !== req.user.user_id && !isAdmin(req)) return problem(403, 'FORBIDDEN', 'Only the person who added this file or an admin can do this.');
    archivedAssets.delete(`${req.tenantId}:${file.asset_id}`);
    return json(200, { asset_id: file.asset_id, archived: null });
  },

  /* ---------- Policy administration (NRC-20 on Firoz's NRC-4 contract, api/policyAdmin.ts) ---------- */

  'GET /policy-bundles': (req) => {
    const denied = needPolicyReader(req);
    if (denied) return denied;
    const state = req.query.get('state');
    const before = Number(req.query.get('before_version')) || Number.POSITIVE_INFINITY;
    const limit = Number(req.query.get('limit')) || 20;
    if (limit > 50) return tooBig();
    const all = policyBundlesOf(req).map((b) => b.detail)
      .filter((d) => (!state || d.lifecycle_state === state) && d.version < before)
      .sort((a, b) => b.version - a.version);
    const items = all.slice(0, limit);
    return json(200, { items, next_cursor: all.length > limit ? items[items.length - 1].version : null });
  },

  'GET /policy-bundles/:id': (req) => withPolicyBundle(req, (b) => json(200, b.detail, { ETag: `"${b.detail.revision}"` })),

  'GET /policy-bundles/:id/rule-records': (req) => withPolicyBundle(req, (b) => {
    // Proposed items are left out unless include_proposals=true, which needs policy:manage.
    const proposals = req.query.get('include_proposals') === 'true';
    if (proposals) {
      const denied = needCap(req, 'policy:manage');
      if (denied) return denied;
      return json(200, { items: b.rules, next_cursor: null });
    }
    const approved = b.rules.filter((r) => r.node.review_state === 'APPROVED')
      .map((r) => ({ ...r, wordings: r.wordings.filter((w) => w.review_state === 'APPROVED') }));
    return json(200, { items: approved, next_cursor: null });
  }),

  'GET /policy-bundles/:id/nodes': (req) => withPolicyBundle(req, (b) => json(200, { items: [...b.rules.map((r) => r.node), ...b.nodes], next_cursor: null })),
  'GET /policy-bundles/:id/edges': (req) => withPolicyBundle(req, (b) => json(200, { items: b.edges, next_cursor: null })),
  'GET /policy-bundles/:id/checks': (req) => withPolicyBundle(req, (b) => json(200, { issues: b.issues })),
  'GET /policy-bundles/:id/audit': (req) => withPolicyBundle(req, (b) => (Number(req.query.get('limit')) > 50 ? tooBig() : json(200, { items: b.audit, next_cursor: null }))),

  'POST /policy-bundles/:id/transitions': (req) => withPolicyBundle(req, (b) => {
    const { command, reason } = (req.body ?? {}) as { command?: BundleCommand; reason?: string | null };
    const step = command ? POLICY_STEPS[command] : undefined;
    if (!command || !step) return fieldsProblem([{ loc: ['body', 'command'], msg: 'Choose a command.', type: 'value_error' }]);
    const stale = checkRevision(req, b);
    if (stale) return stale;
    const caps = req.tenantId ? req.user.grants[req.tenantId]?.capabilities ?? [] : [];
    if (!step.caps.some((c) => caps.includes(c))) return problem(403, 'FORBIDDEN', 'Your role does not allow this.');
    const d = b.detail;
    const allowed = step.from.includes(d.lifecycle_state) && !(command === 'rollback' && !d.activated_at);
    if (!allowed) return problem(409, 'POLICY_BUNDLE_STATE', `A ${d.lifecycle_state.toLowerCase()} rulebook cannot do this.`, false, { state: d.lifecycle_state, allowed: step.from });
    if (step.reason && !reason?.trim()) return fieldsProblem([{ loc: ['body', 'reason'], msg: 'Give a reason.', type: 'value_error' }]);
    if ((command === 'approve' || command === 'activate') && b.issues.length) {
      return problem(409, 'POLICY_BUNDLE_HAS_ISSUES', 'Fix the problems first.', false, { issues: b.issues });
    }
    const now = new Date().toISOString();
    const who = req.user.user_id;
    const log = (bundle: MockPolicyBundle, action: PolicyAuditAction, from: BundleState | null, to: BundleState, why: string | null) =>
      bundle.audit.unshift({ id: crypto.randomUUID(), action, from_state: from, to_state: to, actor: who, reason: why, details: {}, request_id: null, created_at: now });
    const move = (bundle: MockPolicyBundle, to: BundleState, action: PolicyAuditAction, why: string | null) => {
      log(bundle, action, bundle.detail.lifecycle_state, to, why);
      Object.assign(bundle.detail, { lifecycle_state: to, revision: bundle.detail.revision + 1, updated_at: now });
    };
    const from = d.lifecycle_state;
    if (command === 'approve' || command === 'build') {
      // Simulation: the index build finishes at once (APPROVED → BUILDING → READY on the server).
      if (command === 'approve') { log(b, 'APPROVE', from, 'APPROVED', null); Object.assign(d, { approved_by: who, approved_at: now }); }
      log(b, 'BUILD_STARTED', 'APPROVED', 'BUILDING', null);
      move(b, 'READY', 'BUILD_READY', null);
    } else if (command === 'activate' || command === 'rollback') {
      const current = policyBundlesOf(req).find((x) => x.detail.lifecycle_state === 'ACTIVE' && x !== b);
      if (current) move(current, 'RETIRED', 'RETIRE', `Replaced by version ${d.version}.`);
      move(b, 'ACTIVE', command === 'activate' ? 'ACTIVATE' : 'ROLLBACK', reason ?? null);
      Object.assign(d, { activated_by: who, activated_at: now });
    } else {
      move(b, step.to, POLICY_AUDIT[command], reason ?? null);
    }
    saveWorkspaces();
    return json(200, d, { ETag: `"${d.revision}"` });
  }),

  'POST /policy-bundles/:id/review-decisions': (req) => withPolicyBundle(req, (b) => {
    const { item_kind: kind, item_id: id, decision, note } = (req.body ?? {}) as { item_kind?: string; item_id?: string; decision?: 'APPROVED' | 'REJECTED'; note?: string | null };
    const stale = checkRevision(req, b);
    if (stale) return stale;
    if (!['DRAFT', 'REVIEW'].includes(b.detail.lifecycle_state)) {
      return problem(409, 'POLICY_BUNDLE_STATE', 'Items can be reviewed only in a draft or a rulebook in review.', false, { state: b.detail.lifecycle_state, allowed: ['DRAFT', 'REVIEW'] });
    }
    const nodes = [...b.rules.map((r) => r.node), ...b.nodes];
    const item = kind === 'node' ? nodes.find((n) => n.id === id)
      : kind === 'edge' ? b.edges.find((e) => e.id === id)
        : kind === 'wording' ? b.rules.flatMap((r) => r.wordings).find((w) => w.id === id) : undefined;
    if (!item || !decision) return problem(404, 'NOT_FOUND', 'This item does not exist in the rulebook.');
    const node = kind === 'node' ? nodes.find((n) => n.id === id) : undefined;
    const wording = kind === 'wording' ? b.rules.flatMap((r) => r.wordings).find((w) => w.id === id) : undefined;
    const needed: Capability = (node && (node.node_type === 'EXCEPTION' || node.node_type === 'DISCLOSURE')) || wording?.kind === 'STUDY_APPROVED_WORDING' ? 'policy:approve' : 'policy:manage';
    const denied = needCap(req, needed);
    if (denied) return denied;
    const now = new Date().toISOString();
    Object.assign(item, { review_state: decision, reviewed_by: req.user.user_id, reviewed_at: now, review_note: note ?? null });
    recheckPolicyBundle(b);
    b.audit.unshift({ id: crypto.randomUUID(), action: 'REVIEW', from_state: b.detail.lifecycle_state, to_state: b.detail.lifecycle_state, actor: req.user.user_id, reason: note ?? null, details: { item_kind: kind, decision }, request_id: null, created_at: now });
    Object.assign(b.detail, { revision: b.detail.revision + 1, updated_at: now });
    saveWorkspaces();
    return json(200, b.detail, { ETag: `"${b.detail.revision}"` });
  }),

  'POST /policy-bundles': (req) => {
    const denied = needCap(req, 'policy:manage');
    if (denied) return denied;
    // The API requires the key here (a 422 on staging, 7 Dec 2026, when the web left it out).
    if (!req.idempotencyKey || !/^[A-Za-z0-9_-]{8,128}$/.test(req.idempotencyKey)) {
      return fieldsProblem([{ loc: ['header', 'Idempotency-Key'], msg: 'Field required', type: 'missing' }]);
    }
    const body = (req.body ?? {}) as { name?: string; source_ref?: string; is_synthetic?: boolean; based_on_bundle_id?: string | null };
    if (!body.name?.trim() || !body.source_ref?.trim()) return fieldsProblem([{ loc: ['body', 'name'], msg: 'Give the rulebook a name.', type: 'value_error' }]);
    const all = policyBundlesOf(req);
    const base = body.based_on_bundle_id ? all.find((x) => x.detail.id === body.based_on_bundle_id) : undefined;
    if (body.based_on_bundle_id && !base) return problem(404, 'NOT_FOUND', 'The version to copy does not exist.');
    const now = new Date().toISOString();
    const version = Math.max(0, ...all.map((x) => x.detail.version)) + 1;
    // The new draft starts as a copy of the base version's rules, links and review states.
    const parts = base ? structuredClone({ rules: base.rules, nodes: base.nodes, edges: base.edges }) : { rules: [], nodes: [], edges: [] };
    const copy: MockPolicyBundle = {
      ...parts, issues: [], audit: [],
      detail: {
        id: crypto.randomUUID(), version, name: body.name, source_ref: body.source_ref, is_synthetic: !!body.is_synthetic, lifecycle_state: 'DRAFT', revision: 1,
        based_on_bundle_id: base?.detail.id ?? null, approved_by: null, approved_at: null, activated_by: null, activated_at: null, last_error_code: null,
        created_at: now, updated_at: now, rule_count: parts.rules.length,
      },
    };
    copy.audit = [{ id: crypto.randomUUID(), action: 'CREATE', from_state: null, to_state: 'DRAFT', actor: req.user.user_id, reason: null, details: {}, request_id: null, created_at: now }];
    recheckPolicyBundle(copy);
    all.push(copy);
    saveWorkspaces();
    return json(201, copy.detail, { ETag: '"1"' });
  },

  'POST /policy-bundles/:id/rule-records': (req) => withPolicyDraft(req, (b, now) => {
    const body = (req.body ?? {}) as Partial<MockPolicyBundle['rules'][number]> & { text?: string; input_kinds?: MockPolicyBundle['nodes'][number]['input_kinds'] };
    const errs = policyRuleErrors(body, true);
    if (b.rules.some((r) => r.rule_id === body.rule_id)) errs.push({ loc: ['body', 'rule_id'], msg: 'This rule ID is already in the rulebook.', type: 'value_error' });
    if (errs.length) return fieldsProblem(errs);
    const id = crypto.randomUUID();
    const rule: MockPolicyBundle['rules'][number] = {
      id, rule_id: body.rule_id!, rule_version: 1, title: body.title!, requirement: body.requirement!, gate: body.gate!, severity: body.severity!,
      mandatory: !!body.mandatory, check_type: body.check_type!, wordings: [],
      node: {
        review_state: 'PROPOSED', origin: 'HUMAN', reviewed_by: null, reviewed_at: null, review_note: null, id: crypto.randomUUID(), node_key: body.rule_id!,
        node_type: 'RULE', text: body.text!, language: 'en', source_clause_id: null, input_kinds: body.input_kinds ?? [],
        channels: [], post_formats: [], languages: [], audiences: [], jurisdictions: [], study_ids: [], effective_from: null, effective_to: null, required_study_fact: null,
      },
    };
    b.rules.push(rule);
    b.detail.rule_count = b.rules.length;
    editedPolicyBundle(req, b, now);
    return json(201, rule);
  }),

  'PATCH /policy-bundles/:id/rule-records/:ruleId': (req) => withPolicyDraft(req, (b, now) => {
    const rule = b.rules.find((r) => r.id === req.params.ruleId);
    if (!rule) return problem(404, 'NOT_FOUND', 'This rule is not in the rulebook.');
    const body = (req.body ?? {}) as Partial<MockPolicyBundle['rules'][number]>;
    const errs = policyRuleErrors({ ...rule, ...body }, false);
    if (errs.length) return fieldsProblem(errs);
    for (const k of ['title', 'requirement', 'gate', 'severity', 'mandatory', 'check_type'] as const) if (body[k] !== undefined && body[k] !== null) Object.assign(rule, { [k]: body[k] });
    // An edited rule goes back to review.
    Object.assign(rule.node, { review_state: 'PROPOSED', reviewed_by: null, reviewed_at: null, review_note: null });
    editedPolicyBundle(req, b, now);
    return json(200, rule);
  }),

  'POST /policy-bundles/:id/rule-records/:ruleId/wordings': (req) => withPolicyDraft(req, (b, now) => {
    const rule = b.rules.find((r) => r.id === req.params.ruleId);
    if (!rule) return problem(404, 'NOT_FOUND', 'This rule is not in the rulebook.');
    const body = (req.body ?? {}) as { kind?: MockPolicyBundle['rules'][number]['wordings'][number]['kind']; text?: string };
    if (!body.kind) return fieldsProblem([{ loc: ['body', 'kind'], msg: 'Choose a kind.', type: 'value_error' }]);
    if (!body.text?.trim()) return fieldsProblem([{ loc: ['body', 'text'], msg: 'Type the wording.', type: 'value_error' }]);
    const wording = {
      review_state: 'PROPOSED' as const, origin: 'HUMAN' as const, reviewed_by: null, reviewed_at: null, review_note: null, id: crypto.randomUUID(),
      policy_rule_id: rule.id, language: 'en' as const, kind: body.kind, text: body.text, source_clause_id: null, translation_of_id: null, created_at: now,
    };
    rule.wordings.push(wording);
    editedPolicyBundle(req, b, now);
    return json(201, wording);
  }),

  /* ---------- Policy source files (NRC-20 on NRC-4) ---------- */

  'POST /policy-sources/uploads': (req) => {
    const denied = needCap(req, 'policy:manage');
    if (denied) return denied;
    const body = (req.body ?? {}) as { name?: string; mime_type?: string; size_bytes?: number; checksum_sha256?: string };
    const uploads = (ws(req).policy_uploads ??= []);
    const earlier = req.idempotencyKey ? uploads.find((u) => u.upload_id === `sim-pu-${req.idempotencyKey}`) : undefined;
    if (earlier) return json(201, earlier);
    if (!body.name?.trim()) return fieldsProblem([{ loc: ['body', 'name'], msg: 'Give the file a name.', type: 'value_error' }]);
    if (!['application/pdf', 'text/plain', 'text/markdown'].includes(body.mime_type ?? '')) {
      return fieldsProblem([{ loc: ['body', 'mime_type'], msg: 'Choose a PDF, a plain text file or a Markdown file.', type: 'value_error' }]);
    }
    if (!body.size_bytes || body.size_bytes > 52_428_800) return fieldsProblem([{ loc: ['body', 'size_bytes'], msg: 'The file is larger than 50 MB.', type: 'value_error' }]);
    const id = `sim-pu-${req.idempotencyKey ?? crypto.randomUUID()}`;
    const upload = {
      upload_id: id, purpose: 'policy_source' as const, status: 'PENDING_UPLOAD' as const, reason: null, name: body.name, mime_type: body.mime_type!,
      size_bytes: body.size_bytes, checksum_sha256: body.checksum_sha256 ?? '', scan: null, created_by: req.user.user_id, created_at: new Date().toISOString(),
      completed_at: null, upload: simStorageTarget(id),
    };
    uploads.push(upload);
    saveWorkspaces();
    return json(201, upload);
  },

  'POST /policy-sources/uploads/:uploadId/upload-url': (req) => withPolicyUpload(req, (u) => {
    u.upload = simStorageTarget(u.upload_id);
    return json(200, u);
  }),

  'POST /policy-sources/uploads/:uploadId/complete': (req) => withPolicyUpload(req, (u) => {
    if (!simStored.has(u.upload_id)) return problem(409, 'UPLOAD_NOT_RECEIVED', 'The file has not arrived yet. Send it, then try again.');
    Object.assign(u, { status: 'SCANNING', upload: null });
    saveWorkspaces();
    return json(202, u);
  }),

  // Simulation: a scan finishes by the next look.
  'GET /policy-sources/uploads/:uploadId': (req) => withPolicyUpload(req, (u) => {
    if (u.status === 'SCANNING') {
      Object.assign(u, { status: 'READY', completed_at: new Date().toISOString(), scan: { engine: 'simulator', simulated: true, scanned_at: new Date().toISOString() } });
      saveWorkspaces();
    }
    return json(200, u);
  }),

  'POST /policy-sources': (req) => {
    const denied = needCap(req, 'policy:manage');
    if (denied) return denied;
    const body = (req.body ?? {}) as { upload_id?: string; title?: string; source_ref?: string; is_synthetic?: boolean; language?: 'en' | 'es' };
    const upload = (ws(req).policy_uploads ?? []).find((u) => u.upload_id === body.upload_id);
    if (!upload) return problem(404, 'NOT_FOUND', 'This upload does not exist.');
    if (upload.status !== 'READY') return problem(409, 'POLICY_SOURCE_UPLOAD_NOT_READY', 'The file is still being checked.');
    if (!body.title?.trim() || !body.source_ref?.trim()) return fieldsProblem([{ loc: ['body', 'title'], msg: 'Give the source a title.', type: 'value_error' }]);
    const sources = (ws(req).policy_sources ??= []);
    const same = sources.find((s) => s.source.checksum_sha256 === upload.checksum_sha256 || s.source.upload_id === upload.upload_id);
    if (same) return json(200, same.source);
    const source = {
      id: crypto.randomUUID(), title: body.title, source_ref: body.source_ref, checksum_sha256: upload.checksum_sha256, language: body.language ?? 'en',
      is_synthetic: !!body.is_synthetic, upload_id: upload.upload_id, extraction_state: 'EXTRACTING' as const, extraction_error_code: null,
      page_count: null, extracted_at: null, created_by: req.user.user_id, created_at: new Date().toISOString(),
    };
    sources.unshift({ source, clauses: [] });
    saveWorkspaces();
    return json(201, source);
  },

  'GET /policy-sources': (req) => {
    const denied = needPolicyReader(req);
    if (denied) return denied;
    if (Number(req.query.get('limit')) > 50) return tooBig();
    return json(200, { items: (ws(req).policy_sources ?? []).map((s) => s.source), next_cursor: null });
  },

  // Simulation: clause reading finishes by the next look, with placeholder clauses.
  'GET /policy-sources/:sourceId': (req) => withPolicySource(req, (s) => {
    if (s.source.extraction_state === 'EXTRACTING') {
      s.clauses = [1, 2].map((n) => ({
        id: crypto.randomUUID(), clause_ref: `${n}.1`, section: `Section ${n}`, page: n, text: `[SYNTHETIC] Placeholder clause ${n}.1 read from ${s.source.title}.`,
        checksum_sha256: String(n).repeat(64), language: s.source.language,
      }));
      Object.assign(s.source, { extraction_state: 'EXTRACTED', page_count: 2, extracted_at: new Date().toISOString() });
      saveWorkspaces();
    }
    return json(200, s.source);
  }),

  'GET /policy-sources/:sourceId/clauses': (req) => withPolicySource(req, (s) => json(200, { items: s.clauses, next_cursor: null })),

  'GET /approvals': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    syncReviewQueue(req);
    return json(200, ws(req).approvals.map((a) => ({ ...a, is_own: a.submitted_by === req.user.user_id })));
  },

  /** Proposed (docs/contracts/workspace.md): the review queue, filtered, sorted and one page at a time. */
  'POST /approvals/search': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const body = (req.body ?? {}) as Partial<ApprovalQuery>;
    const bad = listQueryProblem(body, APPROVAL_SORTS);
    if (bad) return fieldsProblem([bad]);
    syncReviewQueue(req);
    queueSeededApprovals(req);
    const q = body as ApprovalQuery;
    const checkOf = (a: MockWorkspace['approvals'][number]): ApprovalCheck => (a.validation.is_current ? a.validation.outcome : 'STALE');
    const rows = ws(req).approvals.map((a) => ({ ...a, is_own: a.submitted_by === req.user.user_id, post_for_ad: a.post_for_ad ?? false }));
    return json(200, searchList(rows, q, {
      id: (a) => a.approval_id,
      text: (a) => `${a.creative_id} ${a.caption} ${a.study_title} ${a.submitted_by}`,
      keep: (a) => (!q.validation?.length || q.validation.includes(checkOf(a))) && within(a.submitted_at, q.submitted_from, q.submitted_to)
        && (!q.exclude_own || !a.is_own) && (!q.due_before || (!!a.due_at && a.due_at < q.due_before))
        && (!q.decided_from || within(a.decided_at, q.decided_from, undefined)),
      group: { of: (a) => a.state, show: q.state },
      sortValue: (a, key) => a[key as ApprovalSort],
    }));
  },

  /* ---------- Post review (NRC-12): the manifest, the decision and its history, for one post ---------- */

  'GET /creatives/:id/approval-manifest': (req) => {
    // As the API (CreativeReader): anyone who can read the draft reads what a reviewer would approve.
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const c = find(req);
    if (!c) return problem(404, 'NOT_FOUND', 'This draft does not exist or is not available to you.');
    const asked = req.query.get('version');
    const ids = req.query.getAll('channel_account_ids');
    const bad = accountListProblem('query', ids, req.query.get('channel_account_id'));
    if (bad) return bad;
    const read = reviewManifest(req, c, ids.length ? ids : req.query.get('channel_account_id') || null, asked ? Number(asked) : undefined);
    return read instanceof Response ? read : json(200, read);
  },

  'GET /creatives/:id/approvals': (req) => {
    // A publisher reads the history to find the approval a publication rests on.
    const denied = needCap(req, 'approval:decide') && needCap(req, 'publication:manage');
    if (denied) return denied;
    const c = find(req);
    if (!c) return problem(404, 'NOT_FOUND', 'This draft does not exist or is not available to you.');
    if (!req.data.REVIEW_SIM) return problem(503, 'MOCK_DATA_MISSING', 'Simulation needs REVIEW_SIM in src/mocks/data.ts.');
    const all = reviewDecisions(req, c);
    const cursor = req.query.get('cursor');
    const limit = Math.max(1, Math.min(100, Number(req.query.get('limit') ?? 20)));
    const older = [...all].reverse().filter((d) => !cursor || d.approval.sequence < Number(cursor));
    const items = older.slice(0, limit).map((d) => reviewRead(req, c, d.approval));
    return json(200, { items, next_cursor: older.length > limit ? items[items.length - 1].sequence : null, effective: reviewEffective(req, c) });
  },

  /* A checked client post (NRC-40 on API #99): the same review, read from mocks/clientCreatives.ts. */
  'GET /client-creatives/:id/approval-manifest': (req) => {
    const denied = needCap(req, 'approval:decide');
    if (denied) return denied;
    const p = clientForReview(req, req.params.id);
    if (!p) return problem(404, 'NOT_FOUND', 'This post does not exist or is not available to you.');
    const read = clientManifest(req, p, req.query.get('channel_account_id') || null);
    return read instanceof Response ? read : json(200, read);
  },

  'GET /client-creatives/:id/approvals': (req) => {
    const denied = needCap(req, 'approval:decide') && needCap(req, 'publication:manage');
    if (denied) return denied;
    const p = clientForReview(req, req.params.id);
    if (!p) return problem(404, 'NOT_FOUND', 'This post does not exist or is not available to you.');
    const cursor = req.query.get('cursor');
    const limit = Math.max(1, Math.min(100, Number(req.query.get('limit') ?? 20)));
    const older = [...p.decisions].reverse().filter((d) => !cursor || d.approval.sequence < Number(cursor));
    const items = older.slice(0, limit).map((d) => clientRead(req, p, d.approval));
    return json(200, { items, next_cursor: older.length > limit ? items[items.length - 1].sequence : null, effective: clientEffective(req, p) });
  },

  'POST /approvals': (req) => {
    const denied = needCap(req, 'approval:decide');
    if (denied) return denied;
    const key = req.idempotencyKey;
    if (!key || !/^[A-Za-z0-9_-]{8,128}$/.test(key)) {
      return fieldsProblem([{ loc: ['header', 'Idempotency-Key'], msg: 'Send an Idempotency-Key of 8 to 128 letters, digits, _ or -.', type: 'missing' }]);
    }
    const b = (req.body ?? {}) as Partial<Schemas['ApprovalCreate']>;
    if (b.creative_kind === 'client_creative') return clientDecide(req, key, b);
    const c = b.creative_id ? store(req).get(b.creative_id) : undefined;
    if (c?.tenant_id !== req.tenantId) return problem(404, 'NOT_FOUND', 'This draft does not exist or is not available to you.');
    const earlier = reviewDecisions(req, c).find((d) => d.key === key);
    if (earlier) {
      return earlier.payload === JSON.stringify(b)
        ? json(201, reviewRead(req, c, earlier.approval))
        : problem(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used for a different request.');
    }
    if (!['APPROVE', 'REJECT', 'REQUEST_CHANGES'].includes(b.decision ?? '')) return fieldsProblem([{ loc: ['body', 'decision'], msg: 'Choose a decision.', type: 'missing' }]);
    // As the API (MIN_DECISION_REASON_CHARS): Reject and Request changes need a reason of 10 characters or more.
    if (b.decision !== 'APPROVE' && ((b as { reason?: string | null }).reason ?? '').trim().length < 10) return fieldsProblem([{ loc: ['body'], msg: `Value error, reason of at least 10 characters is required for ${b.decision}`, type: 'value_error' }]);
    const olderApi = simApprovalsApi();
    if (olderApi === 'before-81') {
      // The real API refuses body fields it does not know (RequestModel, extra="forbid").
      const extra = (['post_for_ad', 'irb'] as const).filter((k) => k in b);
      if (extra.length) return fieldsProblem(extra.map((k) => ({ loc: ['body', k], msg: 'Extra inputs are not permitted', type: 'extra_forbidden' })));
    }
    const ad = olderApi === 'drops-ad' ? { post_for_ad: false, irb: null } : adDetailsOf(b);
    if (ad instanceof Response) return ad;
    const selfApproved = reviewAuthors(c).includes(req.user.user_id);
    if (selfApproved && !actsAlone(req)) return problem(403, 'SELF_APPROVAL_NOT_ALLOWED', 'You wrote or generated part of this content, so you cannot approve it.');
    const badList = accountListProblem('body', b.channel_account_ids ?? [], b.channel_account_id);
    if (badList) return badList;
    const m = reviewManifest(req, c, b.channel_account_ids?.length ? b.channel_account_ids : b.channel_account_id ?? null);
    if (m instanceof Response) return m;
    if (b.creative_version !== c.version || b.manifest_sha256 !== m.manifest_sha256) {
      return problem(409, 'APPROVAL_MANIFEST_MISMATCH', 'The creative changed since you loaded it. Reload and review it again.', false, { manifest_sha256: m.manifest_sha256, current_version: c.version });
    }
    // The same decision on the same manifest again returns the recorded one, unless its ad details differ (API #81).
    const latest = reviewDecisions(req, c).at(-1)?.approval;
    if (latest && b.expected_sequence === latest.sequence - 1 && latest.decision === b.decision && latest.manifest_sha256 === b.manifest_sha256) {
      const recorded = { post_for_ad: latest.post_for_ad, irb: latest.irb };
      if (JSON.stringify(recorded) !== JSON.stringify(ad)) {
        return problem(409, 'AD_DETAILS_CONFLICT', 'This decision is already recorded with other post-for-ad or IRB details.', false, { approval_id: latest.approval_id, recorded });
      }
      return json(201, reviewRead(req, c, latest), { 'Idempotent-Replayed': 'true' });
    }
    if (b.expected_sequence !== m.latest_sequence) {
      return problem(409, 'DECISION_CONFLICT', 'Someone else decided on this creative first. Reload the history.', false, { current_sequence: m.latest_sequence });
    }
    if (b.decision !== 'APPROVE' && !b.reason?.trim()) return fieldsProblem([{ loc: ['body', 'reason'], msg: 'Say what needs to change.', type: 'missing' }]);
    const acks = b.gap_acknowledgements ?? [];
    // As ApprovalCreate validates it: acknowledgements only with APPROVE, each a note of 20 characters or more.
    if (b.decision !== 'APPROVE' && acks.length) return fieldsProblem([{ loc: ['body'], msg: 'adjudications and gap_acknowledgements are only allowed with APPROVE', type: 'value_error' }]);
    const shortNote = acks.findIndex((g) => (g.note ?? '').trim().length < MIN_GAP_NOTE_CHARS);
    if (shortNote >= 0) return fieldsProblem([{ loc: ['body', 'gap_acknowledgements', String(shortNote), 'note'], msg: `note must have at least ${MIN_GAP_NOTE_CHARS} characters`, type: 'value_error' }]);
    if (b.decision === 'APPROVE') {
      const given = b.adjudications ?? [];
      const missing = m.adjudications_required.filter((a) => !given.some((g) => g.validation_run_id === a.validation_run_id && g.rule_id === a.rule_id && g.reason?.trim()));
      const sameGap = (a: { validation_run_id: string; gap_id: string }, g: { validation_run_id: string; gap_id: string }) => a.validation_run_id === g.validation_run_id && a.gap_id === g.gap_id;
      const missingGaps = m.gap_acknowledgements_required.filter((a) => !acks.some((g) => sameGap(a, g)));
      const invalidGaps = acks.filter((g) => !m.gap_acknowledgements_required.some((a) => sameGap(a, g))).map((g) => ({ validation_run_id: g.validation_run_id, gap_id: g.gap_id }));
      if (m.blockers.length || missing.length || missingGaps.length || invalidGaps.length) {
        return problem(409, 'APPROVAL_NOT_ALLOWED', 'This creative version cannot be approved yet.', false, {
          blockers: m.blockers, missing_adjudications: missing, invalid_adjudications: [], missing_gap_acknowledgements: missingGaps, invalid_gap_acknowledgements: invalidGaps,
        });
      }
    }
    const sim = req.data.REVIEW_SIM;
    if (!sim) return problem(503, 'MOCK_DATA_MISSING', 'Simulation needs REVIEW_SIM in src/mocks/data.ts.');
    const now = Date.now();
    const approval: ApprovalRead = {
      approval_id: `sim-approval-${crypto.randomUUID().slice(0, 8)}`, creative_id: c.id, creative_version: c.version, sequence: m.latest_sequence + 1,
      decision: b.decision!, manifest_sha256: m.manifest_sha256, manifest: m.manifest, channel_account_ids: coveredAccounts(m.manifest),
      approver_sub: req.user.user_id, approver_name: displayName(req, req.user.user_id), approver_roles: req.user.grants[req.tenantId ?? '']?.roles ?? [],
      reason: b.reason?.trim() || null,
      ...ad,
      adjudications: (b.adjudications ?? []).map((g) => {
        const need = m.adjudications_required.find((a) => a.validation_run_id === g.validation_run_id && a.rule_id === g.rule_id);
        return { validation_run_id: g.validation_run_id, input_kind: need?.input_kind ?? 'brief', rule_id: g.rule_id, rule_version: need?.rule_version ?? 1, result: need?.result ?? 'NEEDS_REVIEW', reason: g.reason, evidence: g.evidence ?? null };
      }),
      gap_acknowledgements: acks.map((g) => {
        const need = m.gap_acknowledgements_required.find((a) => a.validation_run_id === g.validation_run_id && a.gap_id === g.gap_id)!;
        return { validation_run_id: g.validation_run_id, input_kind: need.input_kind, gap_id: g.gap_id, code: need.code, reason: need.reason, note: g.note.trim(), acknowledged_by: req.user.user_id, acknowledged_at: new Date(now).toISOString() };
      }),
      // One-person mode drops the separation and says so on the record (API PR #89).
      permission_policy: {
        policy: 'approval-permissions-v1', capability: 'approval:decide', approver_roles: ['reviewer'], separation_required: !actsAlone(req), validity_days: sim.validity_hours / 24,
        ...(actsAlone(req) ? { one_person_mode: true, self_approved: selfApproved } : {}),
      },
      expires_at: new Date(now + sim.validity_hours * 3600_000).toISOString(), created_at: new Date(now).toISOString(),
      fresh: null, stale_reasons: [], invalidations: [],
    };
    const list = reviewDecisions(req, c);
    list.push({ key, payload: JSON.stringify(b), approval });
    mockServer.decisions.set(`${req.tenantId}:${c.id}`, list);
    queueDecision(req, c, approval);
    if (olderApi === 'drops-ad') {
      // An API that takes the approval but answers without the #81 fields at all.
      const { post_for_ad: _p, irb: _i, ...older } = reviewRead(req, c, approval) as unknown as Record<string, unknown>;
      return json(201, older);
    }
    return json(201, reviewRead(req, c, approval));
  },

  /* ---------- Publishing (NRC-14, NRC-49): publications and the tenant's pause ---------- */

  'GET /publications/:id': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const rec = publicationRecord(req, req.params.id);
    if (rec) return json(200, settlePublication(req, rec));
    // The planner's sample posts answer as a PublicationRead too, so a move or cancel can read the version first.
    const sample = ws(req).publications.find((p) => p.publication_id === req.params.id);
    return sample ? json(200, sampleAsRead(sample, sampleVersion(req, sample))) : problem(404, 'NOT_FOUND', 'Publication not found or not visible to you.');
  },

  'POST /publications/:id/retry': (req) => {
    const denied = needCap(req, 'publication:manage');
    if (denied) return denied;
    const rec = publicationRecord(req, req.params.id);
    if (!rec) return problem(404, 'NOT_FOUND', 'Publication not found or not visible to you.');
    const p = settlePublication(req, rec);
    const stale = versionProblem(req, p);
    if (stale) return stale;
    if (p.state === 'UNKNOWN') return stateConflict(p, 'retried', 'An UNKNOWN publication cannot be retried: reconcile it, so a post that may be live is never sent twice.');
    if (p.state !== 'FAILED' && p.state !== 'BLOCKED') return stateConflict(p, 'retried', `A ${p.state} publication cannot be retried. Only FAILED or BLOCKED ones can.`);
    const refused = approvalRefusal(req, p.creative_id, p.approval_id, p.creative_kind);
    if (refused) return refused;
    const at = new Date().toISOString();
    p.attempts.push(newAttempt(p.attempts.length + 1, 'retry', 'QUEUED', at, at));
    Object.assign(p, { state: 'QUEUED', state_code: null, state_message: null, dispatch_at: at, version: p.version + 1, updated_at: at, residual_risk: null });
    return json(202, p);
  },

  'POST /publications/:id/reconcile': (req) => {
    const denied = needCap(req, 'publication:manage');
    if (denied) return denied;
    const rec = publicationRecord(req, req.params.id);
    if (!rec) return problem(404, 'NOT_FOUND', 'Publication not found or not visible to you.');
    const p = settlePublication(req, rec);
    const b = (req.body ?? {}) as Partial<Schemas['PublicationReconcile']>;
    if (!['lookup', 'confirmed_published', 'confirmed_not_published'].includes(b.resolution ?? '')) return fieldsProblem([{ loc: ['body', 'resolution'], msg: 'Choose how the outcome was found.', type: 'missing' }]);
    if (p.state !== 'UNKNOWN') return stateConflict(p, 'reconciled', `Only an UNKNOWN publication can be reconciled; this one is ${p.state}.`);
    const last = p.attempts.at(-1)!;
    const at = new Date().toISOString();
    if (b.resolution === 'lookup') {
      if (!p.provider_post_id) return problem(409, 'RECONCILE_NEEDS_REVIEW', 'No Meta post id is recorded for this post. Check the Page and confirm by hand.');
      markSimulatedPublished(p, last, p.provider_post_id, at, 'lookup');
    } else {
      const note = b.note?.trim() ?? '';
      const errs: FieldError[] = [];
      if (note.length < 10) errs.push({ loc: ['body', 'note'], msg: 'Say what you checked, in at least 10 characters.', type: 'string_too_short' });
      if (b.resolution === 'confirmed_published' && !/^[0-9]{1,64}(_[0-9]{1,64})?$/.test(b.provider_post_id ?? '')) errs.push({ loc: ['body', 'provider_post_id'], msg: 'Give the post id found on the Page (digits, or digits_digits).', type: 'string_pattern_mismatch' });
      if (errs.length) return fieldsProblem(errs);
      Object.assign(last, { outcome_source: 'operator', resolved_by: req.user.user_id, resolution_note: note });
      if (b.resolution === 'confirmed_published') markSimulatedPublished(p, last, b.provider_post_id!, at, 'operator');
      else {
        Object.assign(last, { state: 'FAILED', finished_at: at });
        Object.assign(p, { state: 'FAILED', state_code: 'CONFIRMED_NOT_PUBLISHED', state_message: 'A person checked the Facebook Page and the post is not there. It can be retried.', unknown_since: null, residual_risk: null });
      }
    }
    Object.assign(p, { version: p.version + 1, updated_at: at });
    return json(202, p);
  },

  'GET /publishing-controls': (req) => {
    const denied = needCap(req, 'creative:read');
    return denied ?? json(200, publishingControls(req));
  },

  'POST /publishing-controls/pause': (req) => {
    const denied = needCap(req, 'publication:manage');
    if (denied) return denied;
    const reason = ((req.body ?? {}) as { reason?: string }).reason?.trim() ?? '';
    if (reason.length < 3 || reason.length > 500) return fieldsProblem([{ loc: ['body', 'reason'], msg: 'Say why, in 3 to 500 characters.', type: 'string_too_short' }]);
    mockServer.publishingPause.set(req.tenantId ?? '', { tenant_paused: true, reason, changed_by: req.user.user_id, changed_at: new Date().toISOString() });
    return json(200, publishingControls(req));
  },

  'POST /publishing-controls/resume': (req) => {
    const denied = needCap(req, 'publication:manage');
    if (denied) return denied;
    mockServer.publishingPause.set(req.tenantId ?? '', { tenant_paused: false, reason: null, changed_by: req.user.user_id, changed_at: new Date().toISOString() });
    return json(200, publishingControls(req));
  },

  'GET /accounts': (req) => {
    const denied = needCap(req, 'creative:read');
    // X accounts (NRC-71) are only in /channel-accounts: this older proposed list has no X.
    return denied ?? json(200, ws(req).accounts.filter((a) => (a.channel as string) !== 'x'));
  },

  'GET /publications': (req) => {
    // The contract's list always asks for a page size (limit); the old dummy list never does.
    if (req.query.has('limit')) return publicationList(req);
    const denied = needCap(req, 'creative:read');
    return denied ?? json(200, ws(req).publications);
  },

  /** Proposed (docs/contracts/workspace.md): the publications, filtered, sorted and one page at a time. */
  'POST /publications/search': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const body = (req.body ?? {}) as Partial<PublicationQuery>;
    const bad = listQueryProblem(body, PUBLICATION_SORTS);
    if (bad) return fieldsProblem([bad]);
    const q = body as PublicationQuery;
    const keep = (p: Publication) => (!q.state?.length || q.state.includes(p.state))
      && (!q.channel?.length || p.channels.some((c) => q.channel!.includes(c.channel)))
      && within(p.publish_at, q.publish_from, q.publish_to);
    const text = (p: Publication) => `${p.creative_id} ${p.caption} ${p.study_title} ${p.channels.map((c) => c.account_name).join(' ')}`;
    const page = searchList(ws(req).publications, q, {
      id: (p) => p.publication_id, text, keep,
      group: { of: publicationViews, show: q.view ? [q.view] : [] },
      // A post sent as soon as possible has no publish time: it sorts as the moment it was queued.
      sortValue: (p, key) => (key === 'publish_at' ? p.publish_at ?? p.created_at.slice(0, 16) : p[key as PublicationSort]),
    });
    // The calendar marks: every matching post's day, whatever its view.
    const words = q.q?.trim().toLowerCase();
    const by_day: Record<string, number> = {};
    for (const p of ws(req).publications) {
      if (!p.publish_at || !keep(p) || (words && !text(p).toLowerCase().includes(words))) continue;
      const d = p.publish_at.slice(0, 10);
      by_day[d] = (by_day[d] ?? 0) + 1;
    }
    return json(200, { ...page, by_day });
  },

  /* ---------- One post to several accounts (NRC-68, API PR #93) ---------- */

  'POST /publication-batches': (req) => batchCreate(req),

  'GET /publication-batches/:id': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const rec = mockServer.batches.get(`${req.tenantId}:${req.params.id}`);
    return rec ? json(200, batchRead(req, rec)) : problem(404, 'NOT_FOUND', 'Publication batch not found or not visible to you.');
  },

  'POST /publications': (req) => {
    // The contract's request names the approval it rests on; the old dummy schedule call does not.
    if ((req.body as { approval_id?: unknown } | null)?.approval_id !== undefined) return publicationCreate(req);
    const denied = needCap(req, 'publication:manage');
    if (denied) return denied;
    const b = req.body as Partial<PublicationRequest>;
    const key = `${req.tenantId}:pub:${req.idempotencyKey}`;
    const earlier = mockServer.idempotency.get(key);
    if (earlier) return json(201, ws(req).publications.find((p) => p.publication_id === earlier.id));
    const approval = ws(req).approvals.find((a) => a.creative_id === b.creative_id && a.creative_version === b.creative_version && a.state === 'APPROVED');
    if (!approval) return problem(409, 'NOT_APPROVED', 'Only an approved version can be scheduled. This version has no current approval.');
    const targets = b.targets ?? [];
    const accounts = ws(req).accounts.filter((a) => targets.some((t) => t.account_id === a.account_id));
    const errs: FieldError[] = [];
    if (!accounts.length) errs.push({ loc: ['body', 'targets'], msg: 'Choose at least one account.', type: 'missing' });
    // The server is the authority: every target is checked against what its account can take.
    for (const a of accounts) {
      const t = targets.find((x) => x.account_id === a.account_id)!;
      const fail = (msg: string) => errs.push({ loc: ['body', 'targets'], msg: `${a.name}: ${msg}`, type: 'value_error' });
      if (a.state !== 'CONNECTED' && a.state !== 'TEST_ONLY') fail(`cannot publish. ${a.state_reason ?? 'Reconnect it first.'}`);
      else if (!a.formats.includes(t.format)) fail(`does not accept "${t.format}".`);
      if (a.caption_max != null && codePoints(approval.caption) > a.caption_max) fail(`the caption is longer than ${a.caption_max} characters.`);
      if (a.required_fields.includes('title') && !t.title?.trim()) fail('needs a title.');
      if (a.required_fields.includes('privacy') && !t.privacy) fail('needs a privacy setting.');
      if (a.required_fields.includes('ai_disclosure') && t.ai_disclosure == null) fail('needs the AI-content answer.');
    }
    if (b.publish_at && Date.parse(b.publish_at) < Date.now() - 60_000) errs.push({ loc: ['body', 'publish_at'], msg: 'Choose a time in the future.', type: 'value_error' });
    if (errs.length) return fieldsProblem(errs);
    const pub = {
      publication_id: `sim-pub-${crypto.randomUUID().slice(0, 6)}`, creative_id: b.creative_id!, creative_version: b.creative_version!,
      study_title: approval.study_title, caption: approval.caption, publish_at: b.publish_at ?? null, timezone: b.timezone ?? 'UTC',
      // Simulation never pretends a post went live: "now" stays queued.
      state: (b.publish_at ? 'SCHEDULED' : 'QUEUED') as Publication['state'],
      state_reason: b.publish_at ? null : 'Queued in simulation. Nothing is sent to any social network.',
      created_by: req.user.user_id, created_at: new Date().toISOString(),
      // A manual account is handed off, never sent or shown as published.
      channels: accounts.map((a) => ({
        account_id: a.account_id, channel: a.channel, account_name: a.name, format: targets.find((t) => t.account_id === a.account_id)!.format,
        state: a.publish_mode === 'MANUAL' ? ('MANUAL' as const) : b.publish_at ? ('SCHEDULED' as const) : ('QUEUED' as const),
        permalink: null, error: null,
      })),
    };
    ws(req).publications.unshift(pub);
    mockServer.idempotency.set(key, { payload: JSON.stringify(b), id: pub.publication_id });
    logActivity(req, b.publish_at ? 'scheduled' : 'queued', `${pub.creative_id} v${pub.creative_version}`, '/marketing/publications/planner');
    return json(201, pub);
  },

  'POST /publications/:id/cancel': (req) => {
    const real = publicationRecord(req, req.params.id);
    if (real) return publicationCancel(req, real);
    const denied = needCap(req, 'publication:manage');
    if (denied) return denied;
    const pub = ws(req).publications.find((p) => p.publication_id === req.params.id);
    if (!pub) return problem(404, 'NOT_FOUND', 'This publication does not exist.');
    // As the API: the version seen (If-Match) and an Idempotency-Key, answered as a PublicationRead.
    const stale = versionProblem(req, sampleAsRead(pub, sampleVersion(req, pub)));
    if (stale) return stale;
    if (pub.state !== 'SCHEDULED' && pub.state !== 'QUEUED') return problem(409, 'NOT_CANCELLABLE', 'Only a post that has not been sent can be cancelled.');
    pub.state = 'CANCELLED';
    pub.state_reason = 'Cancelled before sending.';
    pub.channels.forEach((c) => { c.state = 'CANCELLED'; });
    const version = raiseSampleVersion(req, pub);
    logActivity(req, 'cancelled', pub.publication_id, '/marketing/publications/planner');
    saveWorkspaces();
    return json(200, { ...sampleAsRead(pub, version), state: 'CANCELLED', cancelled_at: new Date().toISOString() });
  },

  'POST /publications/:id/reschedule': (req) => {
    const real = publicationRecord(req, req.params.id);
    if (real) return publicationReschedule(req, real);
    const denied = needCap(req, 'publication:manage');
    if (denied) return denied;
    const pub = ws(req).publications.find((p) => p.publication_id === req.params.id);
    if (!pub) return problem(404, 'NOT_FOUND', 'This publication does not exist.');
    const stale = versionProblem(req, sampleAsRead(pub, sampleVersion(req, pub)));
    if (stale) return stale;
    if (pub.state !== 'SCHEDULED') return problem(409, 'NOT_RESCHEDULABLE', 'Only a scheduled post that has not been sent can be moved.');
    // The contract's PublicationReschedule (extra fields refused), answered as a PublicationRead.
    const b = (req.body ?? {}) as Partial<Schemas['PublicationReschedule']> & Record<string, unknown>;
    const extra = Object.keys(b).find((k) => !['publish_now', 'scheduled_local_time', 'timezone'].includes(k));
    if (extra) return fieldsProblem([{ loc: ['body', extra], msg: 'Extra inputs are not permitted', type: 'extra_forbidden' }]);
    const local = b.scheduled_local_time;
    if (!local) return fieldsProblem([{ loc: ['body', 'scheduled_local_time'], msg: 'Choose a date and time.', type: 'missing' }]);
    if (Date.parse(local) < Date.now() - 60_000) return fieldsProblem([{ loc: ['body', 'scheduled_local_time'], msg: 'Choose a time in the future.', type: 'value_error' }]);
    pub.publish_at = local.slice(0, 16);
    pub.timezone = b.timezone ?? pub.timezone;
    const version = raiseSampleVersion(req, pub);
    logActivity(req, 'rescheduled', pub.publication_id, '/marketing/publications/planner');
    saveWorkspaces();
    return json(200, sampleAsRead(pub, version));
  },

  // Names for user ids (API: POST /members/lookup), any member may ask; unknown ids get null.
  'POST /members/lookup': (req) => {
    const subs = (req.body as { user_subs?: unknown } | undefined)?.user_subs;
    if (!Array.isArray(subs) || subs.length === 0 || subs.length > 200 || !subs.every((x) => typeof x === 'string')) {
      return json(422, { code: 'VALIDATION_ERROR', message: 'Send 1 to 200 user ids.', request_id: 'sim', details: [], retryable: false });
    }
    const names = new Map(ws(req).members.map((m) => [m.user_id, m.name] as const));
    return json(200, { items: [...new Set(subs)].map((s) => ({ user_sub: s, display_name: names.get(s) ?? null })) });
  },

  'GET /members': (req) => {
    const denied = needCap(req, 'membership:manage');
    return denied ?? json(200, ws(req).members);
  },

  'POST /members': (req) => {
    const denied = needCap(req, 'membership:manage');
    if (denied) return denied;
    const b = req.body as { name?: string; email?: string; roles?: Member['roles'] };
    const errs: FieldError[] = [];
    if (!b.name?.trim()) errs.push({ loc: ['body', 'name'], msg: 'Enter their name.', type: 'missing' });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.email ?? '')) errs.push({ loc: ['body', 'email'], msg: 'Enter a work email address.', type: 'value_error' });
    else if (!b.email?.endsWith('.test')) errs.push({ loc: ['body', 'email'], msg: 'In simulation, use an example.test address.', type: 'value_error' });
    if (!b.roles?.length) errs.push({ loc: ['body', 'roles'], msg: 'Give them at least one role.', type: 'missing' });
    if (ws(req).members.some((m) => m.email === b.email)) errs.push({ loc: ['body', 'email'], msg: 'This person is already a member.', type: 'value_error' });
    if (errs.length) return fieldsProblem(errs);
    const m: Member = { user_id: `sim-inv-${crypto.randomUUID().slice(0, 6)}`, name: b.name!.trim(), email: b.email!, roles: b.roles!, status: 'INVITED', mfa: false, last_active_at: null };
    ws(req).members.push(m);
    logActivity(req, 'invited', m.name, '/marketing/team');
    return json(201, m);
  },

  'PATCH /members/:id': (req) => {
    const denied = needCap(req, 'membership:manage');
    if (denied) return denied;
    const m = ws(req).members.find((x) => x.user_id === req.params.id);
    if (!m) return problem(404, 'NOT_FOUND', 'This person is not a member.');
    const b = req.body as { roles?: Member['roles'] };
    if (!b.roles?.length) return fieldsProblem([{ loc: ['body', 'roles'], msg: 'Keep at least one role.', type: 'missing' }]);
    if (m.user_id === req.user.user_id && !b.roles.includes('admin')) return problem(409, 'LAST_ADMIN', 'You cannot remove your own administrator role.');
    m.roles = b.roles;
    logActivity(req, 'changed roles of', m.name, '/marketing/team');
    return json(200, m);
  },

  /* ---------- Generation usage and balance (NRC-44, proposed contract) ---------- */

  'GET /usage/balance': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const u = req.data.USAGE?.[req.tenantId ?? ''];
    return json(200, withReconciliation(u?.balance ?? {
      provider: 'Higgsfield (simulation)', currency: 'USD', source: 'UNAVAILABLE', amount: null, as_of: null,
      reserved: '0.00', allocation: null, low_threshold: '5.00', recharge_url: null, provider_tokens: null,
    }));
  },

  // API PR 83: an admin records the console balance (SNAPSHOT) or funds added (TOP_UP); the balance follows it.
  'POST /usage/balance-entries': (req) => {
    const denied = needCap(req, 'membership:manage');
    if (denied) return denied;
    const b = (req.body ?? {}) as { kind?: string; amount?: string; note?: string | null };
    if (b.kind !== 'SNAPSHOT' && b.kind !== 'TOP_UP') return fieldsProblem([{ loc: ['body', 'kind'], msg: 'Choose what you are recording.', type: 'missing' }]);
    const amount = Number(b.amount);
    if (!b.amount || !Number.isFinite(amount) || amount < 0) return fieldsProblem([{ loc: ['body', 'amount'], msg: 'Enter an amount in dollars, 0 or more.', type: 'value_error' }]);
    const usage = (req.data.USAGE ??= {});
    const u = (usage[req.tenantId ?? ''] ??= { attempts: [] } as unknown as NonNullable<MockData['USAGE']>[string]);
    const at = new Date().toISOString();
    const before = u.balance?.amount != null ? Number(u.balance.amount) : 0;
    const now = b.kind === 'SNAPSHOT' ? amount : before + amount;
    u.balance = { ...u.balance, source: 'LIVE', amount: now.toFixed(2), as_of: at };
    return json(201, { id: `sim-entry-${crypto.randomUUID()}`, provider: 'higgsfield', kind: b.kind, amount: amount.toFixed(6), as_of: at, note: b.note ?? null, recorded_by: req.user.user_id, created_at: at });
  },

  'GET /usage/attempts': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const q = req.query;
    const all = (req.data.USAGE?.[req.tenantId ?? '']?.attempts ?? [])
      .filter((a) => (!q.get('model') || a.model === q.get('model'))
        && (!q.get('creative_id') || a.creative_id === q.get('creative_id'))
        && (!q.get('from') || a.created_at >= `${q.get('from')}T00:00:00Z`)
        && (!q.get('to') || a.created_at <= `${q.get('to')}T23:59:59Z`))
      .sort((x, y) => y.created_at.localeCompare(x.created_at));
    const offset = Number(q.get('cursor') ?? 0) || 0;
    const limit = Math.min(200, Math.max(1, Number(q.get('limit')) || USAGE_PAGE));
    const items = all.slice(offset, offset + limit);
    const sum = (pick: (a: (typeof all)[number]) => string | null) => sumMoney(all.map(pick).filter((v): v is string => v != null));
    return json(200, {
      items,
      next_cursor: offset + limit < all.length ? String(offset + limit) : null,
      totals: {
        attempts: all.length,
        estimated: sum((a) => a.estimated),
        reserved: sum((a) => (a.status === 'RESERVED' ? a.estimated : null)),
        confirmed: sum((a) => a.confirmed),
        refunded: sum((a) => a.refunded),
        unknown: all.filter((a) => a.status === 'UNKNOWN').length,
      },
    });
  },

  'GET /usage/prices': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    return req.data.PRICES ? json(200, req.data.PRICES) : problem(503, 'PRICES_UNAVAILABLE', 'Prices are not available right now.', true);
  },

  // API #122: billing alerts. Stored ones first; otherwise the open ones follow the balance.
  'GET /usage/alerts': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const u = req.data.USAGE?.[req.tenantId ?? ''];
    if (u?.alerts) return json(200, { items: u.alerts });
    const b = withReconciliation(u?.balance ?? null);
    const items = [];
    if (b?.source === 'SNAPSHOT' || b?.stale) items.push({ id: 'sim-alert-stale', kind: 'STALE_SNAPSHOT', opened_at: b.as_of ?? new Date().toISOString(), cleared_at: null, amount: null, count: null });
    if (b?.available_to_spend != null && toMicros(b.available_to_spend) <= toMicros(b.low_threshold)) {
      items.push({ id: 'sim-alert-low', kind: 'LOW_BALANCE', opened_at: b.as_of ?? new Date().toISOString(), cleared_at: null, amount: b.available_to_spend, count: null });
    }
    return json(200, { items });
  },

  // API #122: the monthly allocation; an administrator sets it (null removes the cap).
  'GET /usage/allocation': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    return json(200, allocationOf(req));
  },
  'PUT /usage/allocation': (req) => {
    const denied = needCap(req, 'membership:manage');
    if (denied) return denied;
    const raw = (req.body as { amount?: unknown } | null)?.amount;
    const usage = (req.data.USAGE ??= {});
    const u = (usage[req.tenantId ?? ''] ??= { attempts: [] } as unknown as NonNullable<MockData['USAGE']>[string]);
    if (raw === null) {
      u.balance = { ...u.balance, allocation: null };
    } else {
      const n = Number(raw);
      if (typeof raw !== 'string' || !Number.isFinite(n) || n < 0 || n > 1_000_000) return fieldsProblem([{ loc: ['body', 'amount'], msg: 'Enter an amount in dollars, from 0 to 1,000,000.', type: 'value_error' }]);
      const { billed, reserved } = allocationOf(req);
      const left = toMicros(n.toFixed(2)) - toMicros(billed) - toMicros(reserved);
      u.balance = { ...u.balance, allocation: { allocated: n.toFixed(2), confirmed_used: billed, reserved, remaining: fromMicros(left < 0n ? 0n : left) } };
    }
    u.allocation_set = { by: req.user.user_id, at: new Date().toISOString() };
    return json(200, allocationOf(req));
  },

  // API #122: price a plan of usable images against what can be spent. Read-only.
  'POST /usage/forecasts': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const lines = (req.body as { items?: { model?: string; count?: number; kind?: string }[] } | null)?.items ?? [];
    if (!lines.length || lines.some((l) => !l.model || !Number.isInteger(l.count) || (l.count ?? 0) < 1 || (l.count ?? 0) > 100000)) {
      return fieldsProblem([{ loc: ['body', 'items'], msg: 'Each line needs a model and 1 to 100,000 images.', type: 'value_error' }]);
    }
    const b = withReconciliation(req.data.USAGE?.[req.tenantId ?? '']?.balance ?? null);
    const allocation = b?.allocation ? b.allocation.remaining : null;
    const available = b?.available_to_spend ?? null;
    const reason = !b || b.source === 'UNAVAILABLE' || available == null ? 'NO_BALANCE' : b.source === 'SNAPSHOT' || b.stale ? 'STALE_BALANCE' : null;
    const spendable = reason ? null : allocation != null && toMicros(allocation) < toMicros(available!) ? allocation : available;
    const ALLOWANCE = 0.5;
    const withRetries = (micros: bigint, count: number) => (micros * BigInt(Math.round(count * (1 + ALLOWANCE) * 1000))) / 1000n;
    const items = lines.map((l) => {
      const prices = (req.data.PRICES?.items ?? []).filter((p) => p.model === l.model);
      const kind = prices[0]?.kind ?? (l.kind === 'video' ? 'video' : 'image');
      const lineReason = !prices.length ? 'MODEL_NOT_ENABLED' : kind === 'video' ? 'VIDEO_NOT_PRICED' : null;
      if (lineReason) return { kind, model: l.model!, count: l.count!, status: 'UNAVAILABLE', reason: lineReason, unit_price: null, unit_price_max: null, price_source: null, price_as_of: null, cost: null, cost_max: null, affordable_min: null, affordable_max: null };
      const units = prices.map((p) => toMicros(p.unit_price)).sort((x, y) => (x < y ? -1 : 1));
      const [lo, hi] = [units[0], units[units.length - 1]];
      const per = (u: bigint) => withRetries(u, 1);
      return {
        kind, model: l.model!, count: l.count!, status: 'AVAILABLE', reason: null,
        unit_price: fromMicros(lo), unit_price_max: fromMicros(hi), price_source: 'PINNED', price_as_of: req.data.PRICES?.as_of ?? null,
        cost: fromMicros(withRetries(lo, l.count!)), cost_max: fromMicros(withRetries(hi, l.count!)),
        affordable_min: spendable != null ? Number(toMicros(spendable) / per(hi)) : null,
        affordable_max: spendable != null ? Number(toMicros(spendable) / per(lo)) : null,
      };
    });
    const priced = items.every((i) => i.cost != null);
    const total = priced ? sumMoney(items.map((i) => i.cost)) : null;
    const totalMax = priced ? sumMoney(items.map((i) => i.cost_max)) : null;
    const fit = !reason && priced && spendable != null && total && totalMax
      ? (toMicros(totalMax) <= toMicros(spendable) ? 'FITS' : toMicros(total) <= toMicros(spendable) ? 'MAY_FIT' : 'DOES_NOT_FIT') : null;
    return json(200, {
      provider: b?.provider ?? 'Higgsfield (simulation)', currency: 'USD', status: fit ? 'AVAILABLE' : 'UNAVAILABLE',
      reason: reason ?? (priced ? null : items.find((i) => i.reason)?.reason ?? null),
      as_of: new Date().toISOString(), balance_as_of: b?.reconciled_at ?? null,
      available_to_spend: available, allocation_remaining: allocation, spendable, regeneration_allowance: String(ALLOWANCE),
      total_cost: total, total_cost_max: totalMax, fit, items,
    });
  },

  /* Simulation tools, for testing failure paths by hand and in e2e. */

  'POST /__sim/creatives/:id/concurrent-edit': (req) => {
    const c = find(req);
    if (!c) return problem(404, 'NOT_FOUND', 'No such draft.');
    applyEdit(c, c.current_prompt, `${c.caption ?? ''} (edited by someone else)`.trim(), c.image_text ?? null);
    return json(200, { version: c.version });
  },

  'POST /__sim/fail-next-save': () => {
    mockServer.failNextWrite = true;
    return json(200, { ok: true });
  },
};

/* ---------- Creatives helpers ---------- */

interface FieldError { loc: (string | number)[]; msg: string; type: string }

const store = (req: MockRequest) => mockServer.creatives(req.data.CREATIVES);
const find = (req: MockRequest) => {
  const c = store(req).get(req.params.id);
  return c?.tenant_id === req.tenantId ? c : undefined;
};
const etagOf = (c: MockCreative) => `"${c.version}"`;
const codePoints = (s: string) => [...s].length;

function needCreate({ user, tenantId }: MockRequest) {
  const grant = tenantId ? user.grants[tenantId] : undefined;
  return grant?.capabilities.includes('creative:write')
    ? null
    : problem(403, 'FORBIDDEN', 'Your role cannot create or edit drafts here.');
}

function writeFails() {
  if (!mockServer.failNextWrite) return false;
  mockServer.failNextWrite = false;
  return true;
}

function checkSetup(data: MockData, b: { language?: string; channel?: string; post_format?: string }): FieldError[] {
  const errs: FieldError[] = [];
  if (!data.LANGUAGES.some((l) => l === b.language)) errs.push({ loc: ['body', 'language'], msg: 'Choose a supported language.', type: 'value_error' });
  if (!data.POST_FORMATS.some((f) => f.channel === b.channel && f.post_format === b.post_format)) {
    errs.push({ loc: ['body', 'post_format'], msg: 'Choose a supported post format.', type: 'value_error' });
  }
  return errs;
}

function checkText(prompt: string | undefined, caption: string | null | undefined, promptField: string): FieldError[] {
  const errs: FieldError[] = [];
  if (!prompt?.trim()) errs.push({ loc: ['body', promptField], msg: 'Describe the post you want.', type: 'missing' });
  else if (codePoints(prompt) > PROMPT_MAX) errs.push({ loc: ['body', promptField], msg: `Shorten the brief to ${PROMPT_MAX} characters.`, type: 'string_too_long' });
  if (caption && codePoints(caption) > CAPTION_MAX) errs.push({ loc: ['body', 'caption'], msg: `Shorten the caption to ${CAPTION_MAX} characters.`, type: 'string_too_long' });
  return errs;
}

/** Dinesh's NRC-2 limits for the words on the image: up to 300 characters on up to 6 lines, no blank lines. */
function checkImageText(text: string | null | undefined): FieldError[] {
  if (!text?.trim()) return [];
  const lines = text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
  if (codePoints(text) > 300) return [{ loc: ['body', 'image_text'], msg: 'Shorten the text on the image to 300 characters.', type: 'string_too_long' }];
  if (lines.length > 6 || lines.some((l) => !l.trim())) return [{ loc: ['body', 'image_text'], msg: 'Use up to 6 lines, with no empty lines.', type: 'value_error' }];
  return [];
}

/**
 * Makes POST /approvals answer like an API without #81 while sessionStorage holds the mode (the
 * e2e tests set it): 'before-81' refuses the ad fields with 422, as every API before #81 does;
 * 'drops-ad' records the approval and leaves the ad answer out of the reply. Anything else: #81.
 */
export const SIM_APPROVALS_API = 'nrc.sim.approvalsApi';
function simApprovalsApi(): 'before-81' | 'drops-ad' | null {
  let mode: string | null = null;
  try { mode = sessionStorage.getItem(SIM_APPROVALS_API); } catch { /* storage blocked */ }
  return mode === 'before-81' || mode === 'drops-ad' ? mode : null;
}

const fieldsProblem = (fields: FieldError[]) => problem(422, 'VALIDATION_FAILED', 'Some fields need a fix.', false, { fields });

/** A material edit: new version. Earlier validation runs stop being current (see readRun). */
function applyEdit(c: MockCreative, prompt: string, caption: string | null, imageText: string | null) {
  c.history = [...(c.history ?? []), versionOf(c)];
  c.current_prompt = prompt;
  c.caption = caption;
  c.image_text = imageText;
  c.version += 1;
  c.updated_at = new Date().toISOString();
  mockServer.saveCreatives();
}

/** Strips the internal tenant_id and sends the ETag header. */
function versioned(req: MockRequest, status: number, c: MockCreative, headers: Record<string, string> = {}) {
  const { tenant_id: _tenant, history: _history, ...rest } = c;
  const creative: Creative = { ...rest, ...briefFieldsOf(c), current_version: c.version, validation_runs: ownPartRuns(runsFor(req, c).map((r) => readRun(r, c))) };
  return json(status, creative, { ETag: etagOf(c), ...headers });
}

/**
 * An older version of a draft, as GET /creatives/{id}?creative_version=N answers (API #82): that
 * version's text, image and checks, with current_version naming the newest. The ETag stays the
 * newest version's, so an edit started from an old view still sends the right If-Match.
 */
function olderVersion(req: MockRequest, c: MockCreative, v: NonNullable<MockCreative['history']>[number]) {
  const { tenant_id: _tenant, history: _history, ...rest } = c;
  const { created_by_name: _name, created_at: savedAt, ...saved } = v;
  const creative: Creative = {
    ...rest, ...briefFieldsOf(c), ...saved, current_version: c.version, updated_at: savedAt,
    validation_runs: ownPartRuns(runsFor(req, c).filter((r) => r.final.creative_version === v.version).map((r) => readRun(r, c))),
  };
  return json(200, creative, { ETag: etagOf(c) });
}

/* ---------- Validation helpers ---------- */

const QUEUED_MS = 700;
const RUNNING_MS = 2200;

const runsFor = (req: MockRequest, c: MockCreative) =>
  [...mockServer.runs(req.data.VALIDATION_RUNS).values()]
    .filter((r) => r.creative_id === c.id && r.tenant_id === c.tenant_id)
    .sort((a, b) => b.started_ms - a.started_ms);

/** The run as it reads now: queued, then running, then its final result. Not current once the draft moved on. */
function readRun(run: MockValidationRun, c: MockCreative): ValidationRunRead {
  const elapsed = Date.now() - run.started_ms;
  const is_current = run.final.creative_version === c.version;
  if (elapsed < RUNNING_MS) {
    return {
      ...run.final, state: elapsed < QUEUED_MS ? 'QUEUED' : 'RUNNING', outcome: null, is_current,
      evaluated_at: null, gates: [], rule_results: [], findings: [], coverage_gaps: [], irb_flag: null,
    };
  }
  // A visibly fake replacement for findings with a span and advice, so "Use the suggested wording" can be tried (NRC-22; real wording comes from NRC-11).
  const findings = run.final.findings.map((f) => ({ ...f, replacement_text: f.text_span && f.suggested_correction ? '[approved wording]' : null }));
  return { ...run.final, findings, is_current, evaluated_at: run.final.evaluated_at ?? new Date(run.started_ms + RUNNING_MS).toISOString() };
}

/**
 * Makes and stores one validation run for a version. The simulation tools can
 * make the next one time out or be unreadable.
 */
/** The text of one part of the current version: the brief, the caption or the words on the image. */
const textOfKind = (c: MockCreative, kind: MockTextKind): string =>
  kind === 'brief' ? c.current_prompt : kind === 'text' ? c.caption ?? '' : c.image_text ?? '';

const KIND_WORD: Record<MockTextKind, string> = { brief: 'brief', text: 'caption', image_text: 'text on the image' };

function makeRun(req: MockRequest, c: MockCreative, inputKind: MockTextKind | 'image' | 'video', assetId: string | null): MockValidationRun {
  const text = inputKind === 'image' || inputKind === 'video' ? '' : textOfKind(c, inputKind);
  const failure = mockServer.nextValidationFailure;
  mockServer.nextValidationFailure = null;
  const lowOcr = inputKind === 'image' && mockServer.nextImageLowOcr;
  if (lowOcr) mockServer.nextImageLowOcr = false;
  const regions = inputKind === 'image' && mockServer.nextImageRegions;
  if (regions) mockServer.nextImageRegions = false;
  const id = `sim-run-${crypto.randomUUID().slice(0, 8)}`;
  const result = failure
    ? {
        outcome: null, gates: [], rule_results: [], findings: [],
        coverage_gaps: [{
          rule_id: null,
          reason: failure === 'timeout'
            ? 'The checking service did not answer in time (simulation). Nothing was assessed.'
            : 'The text could not be read for checking (simulation). Nothing was assessed.',
        }],
      }
    : lowOcr ? IMAGE_LOW_OCR_RESULT
    : regions ? IMAGE_REGIONS_RESULT
    : inputKind === 'image' ? IMAGE_RESULT
    : inputKind === 'video' ? VIDEO_RESULT
      // A few words on an image are never "too short to assess": only the phrase rules apply to them.
      : evaluate(text, inputKind === 'image_text' ? req.data.VALIDATION_RULES.filter((r) => r.check.kind === 'phrases') : req.data.VALIDATION_RULES);
  const run: MockValidationRun = {
    tenant_id: c.tenant_id, creative_id: c.id, started_ms: Date.now(),
    final: {
      validation_run_id: id, job_id: `sim-job-${id.slice(8)}`, input_kind: inputKind,
      creative_version: c.version, state: failure ? 'FAILED' : 'SUCCEEDED', is_current: true,
      evaluated_at: null, input_hash: `sim-${text.length}`, asset_id: inputKind === 'image' || inputKind === 'video' ? assetId : null,
      study_snapshot_version: c.study_snapshot_version, policy_bundle_version: req.data.POLICY_BUNDLE_VERSION,
      ...result,
      // "Needs IRB" (NRC-66, API #121): checked on finished text runs only, as #121 does for brief and caption.
      irb_flag: failure || inputKind === 'image' ? null : simIrbFlag(text),
    },
  };
  mockServer.runs(req.data.VALIDATION_RUNS).set(id, run);
  mockServer.saveRuns();
  return run;
}

const textSetRuns = (req: MockRequest, set: MockTextSet, c: MockCreative): ValidationRunRead[] =>
  set.runs.map((r) => readRun(mockServer.runs(req.data.VALIDATION_RUNS).get(r.validation_run_id)!, c));

function textSetAccepted(req: MockRequest, set: MockTextSet) {
  const c = store(req).get(set.creative_id)!;
  const reads = textSetRuns(req, set, c);
  return {
    text_set_id: set.text_set_id,
    state: reads.some((r) => r.state === 'QUEUED' || r.state === 'RUNNING') ? 'QUEUED' : 'SUCCEEDED',
    fields: reads.map((r) => ({ input_kind: r.input_kind, validation_run_id: r.validation_run_id, state: r.state })),
    not_provided: set.not_provided,
  };
}

/**
 * The fake rewrite of a failed field: each flagged part is replaced by a visibly fake
 * "[approved wording]", so "Use this" shows a real change. Spans are Unicode code points
 * (the API's convention); overlapping spans keep the first. With no spans, the whole
 * field is marked as rewritten.
 */
function simulatedRewrite(text: string, findings: ValidationRunRead['findings'], wording = '[approved wording]'): string {
  const spans = findings.flatMap((f) => (f.text_span ? [f.text_span] : [])).sort((a, b) => b.start - a.start);
  if (!spans.length) return `[Simulated rewrite] ${text}`;
  const points = [...text];
  let before = Infinity;
  for (const s of spans) {
    if (s.end > before) continue;
    points.splice(s.start, s.end - s.start, wording);
    before = s.start;
  }
  return points.join('');
}

const OUTCOME_ORDER: Schemas['Outcome'][] =['FAIL', 'NEEDS_REVIEW', 'PASS'];
const worst = (outcomes: (Schemas['Outcome'] | null)[]): Schemas['Outcome'] | null =>
  OUTCOME_ORDER.find((o) => outcomes.includes(o)) ?? null;

/** The set as GET answers it: the runs, the worst outcome, and visibly fake rewrites for failed fields. */
/**
 * Fake suggestions for one failed field, as API main sends them (Firoz, 4 Dec 2026): up to three
 * items, each a full replacement of the field. Two replace only the flagged parts (FLAGGED_PART);
 * the last rewrites the whole field (WHOLE_FIELD). Visibly fake wording.
 */
function simulatedItems(text: string, findings: ValidationRunRead['findings']): { replacement: string; scope: 'WHOLE_FIELD' | 'FLAGGED_PART' }[] {
  const flagged = findings.some((f) => f.text_span);
  return [
    ...(flagged ? [
      { replacement: simulatedRewrite(text, findings, '[approved wording A]'), scope: 'FLAGGED_PART' as const },
      { replacement: simulatedRewrite(text, findings, '[approved wording B]'), scope: 'FLAGGED_PART' as const },
    ] : []),
    { replacement: `[Simulated rewrite] ${simulatedRewrite(text, findings, '[approved wording]')}`, scope: 'WHOLE_FIELD' as const },
  ];
}

function readTextSet(req: MockRequest, set: MockTextSet, c: MockCreative) {
  const fields = textSetRuns(req, set, c);
  const running = fields.some((r) => r.state === 'QUEUED' || r.state === 'RUNNING');
  const gates = (['completeness', 'study_facts', 'policy', 'media'] as const)
    .map((gate) => ({ gate, outcome: worst(fields.flatMap((f) => f.gates.filter((g) => g.gate === gate).map((g) => g.outcome))) }))
    .filter((g): g is { gate: typeof g.gate; outcome: Schemas['Outcome'] } => g.outcome !== null);
  const failed = fields.filter((f) => f.outcome === 'FAIL');
  const items = failed.flatMap((f) => simulatedItems(textOfKind(c, f.input_kind as MockTextKind), f.findings).map((s) => ({
    input_kind: f.input_kind,
    ...s,
    rule_ids: f.rule_results.filter((r) => r.result === 'FAIL').map((r) => r.rule_id),
    rationale: `Simulated: the ${KIND_WORD[f.input_kind as MockTextKind]} with the flagged parts in approved wording.`,
  })));
  return {
    text_set_id: set.text_set_id, creative_id: set.creative_id, creative_version: set.creative_version,
    state: running ? 'RUNNING' : 'SUCCEEDED',
    outcome: running ? null : worst(fields.map((f) => f.outcome)),
    is_current: set.creative_version === c.version,
    gates: running ? [] : gates,
    fields,
    not_provided: set.not_provided,
    irb_needed: anyIrbNeeded(fields.map((f) => f.irb_flag)),
    suggestions: {
      state: running ? 'RUNNING' : 'SUCCEEDED',
      result: running ? null : items.length ? 'READY' : 'NOT_NEEDED',
      failure: null, is_simulated: true, model_id: running ? null : 'sim-suggest', prompt_version: running ? null : 'sim-1',
      items: running ? [] : items,
    },
  };
}

/** A draft lists its own parts' checks; a video check (NRC-9) is read on its own page. */
const ownPartRuns = (runs: ValidationRunRead[]) => runs.flatMap((r) => {
  const s = summaryOf(r);
  return s.input_kind === 'video' ? [] : [{ ...s, input_kind: s.input_kind }];
});

const summaryOf = (r: ValidationRunRead) => ({
  validation_run_id: r.validation_run_id, input_kind: r.input_kind, creative_version: r.creative_version,
  state: r.state, outcome: r.outcome, is_current: r.is_current, evaluated_at: r.evaluated_at,
});

/** The link-post fields (API main 473f95c), null when the dummy draft has none. */
const briefFieldsOf = (c: MockCreative) => ({
  headline: c.headline ?? null, call_to_action: c.call_to_action ?? null, destination_url: c.destination_url ?? null,
  site: c.site ?? null, audience: c.audience ?? null, visual_instructions: c.visual_instructions ?? null,
});

/** A dummy study as the API sends it: the approved wording records default to none. */

/** Files removed from the library in this tab (key tenant:asset), as the API's archive events. */
const archivedAssets = new Map<string, { archived_at: string; archived_by: string; reason: string | null }>();

/** Instagram copies made in this tab (key tenant:asset), and the attach answers by Idempotency-Key (key tenant:key). */
const convertedAssets = new Map<string, MockAsset>();
const attachReplays = new Map<string, { payload: string; result: Schemas['AttachedMedia'] }>();

const isAdmin = (req: MockRequest): boolean => !!req.tenantId && (req.user.grants[req.tenantId]?.roles ?? []).includes('admin');

/** A library file of this tenant and who added it: a generated image or a finished upload. */
function libraryFile(req: MockRequest, assetId: string): { asset_id: string; created_by: string } | null {
  const creatives = [...store(req).values()].filter((c) => c.tenant_id === req.tenantId);
  const made = [...req.data.ASSETS.filter((a) => a.tenant_id === req.tenantId), ...[...mockServer.jobs().values()].filter((j) => j.tenant_id === req.tenantId && j.kind !== 'video_generation' && jobMadeImage(j)).map((j) => j.asset)]
    .find((a) => a.asset_id === assetId);
  const maker = made && creatives.find((c) => c.id === made.creative_id);
  if (made && maker) return { asset_id: assetId, created_by: maker.created_by };
  const upload = readyUploads(req).find((u) => uploadAsset(req, u).asset_id === assetId);
  return upload ? { asset_id: assetId, created_by: upload.created_by } : null;
}

const versionOf = (c: MockCreative) => ({
  ...briefFieldsOf(c), version: c.version, current_prompt: c.current_prompt, caption: c.caption, image_text: c.image_text ?? null, study_snapshot_id: c.study_snapshot_id,
  language: c.language, channel: c.channel, post_format: c.post_format, asset_id: c.asset_id ?? null, created_by: c.created_by, created_by_name: null, created_at: c.updated_at,
});

/** The first version of a draft that had this image: the version it was made for. */
const madeForVersion = (creatives: MockCreative[], assetId: string): number | undefined => {
  const c = creatives.find((x) => x.asset_id === assetId || x.history?.some((v) => v.asset_id === assetId));
  return c ? [...(c.history ?? []), versionOf(c)].find((v) => v.asset_id === assetId)?.version : undefined;
};

/** The display name of a user in the simulation, or null when there is none (as the API answers). */
const displayName = (req: MockRequest, userId: string): string | null => req.data.USERS.find((u) => u.user_id === userId)?.display_name ?? null;

/** Rulebooks and policy sources: any one of the three policy capabilities (the API's PolicyReader). */
function needPolicyReader(req: MockRequest) {
  const caps = (req.tenantId ? req.user.grants[req.tenantId]?.capabilities : undefined) ?? [];
  return (['policy:manage', 'policy:approve', 'policy:activate'] as Capability[]).some((c) => caps.includes(c))
    ? null
    : problem(403, 'FORBIDDEN', 'Your role does not allow this.');
}

/** Like the API: policy lists return at most 50 per page. */
const tooBig = () => fieldsProblem([{ loc: ['query', 'limit'], msg: 'Input should be less than or equal to 50', type: 'less_than_equal' }]);

const policyBundlesOf = (req: MockRequest): MockPolicyBundle[] => (ws(req).policy_bundles ??= []);

type BundleState = MockPolicyBundle['detail']['lifecycle_state'];
type BundleCommand = 'submit' | 'return_to_draft' | 'approve' | 'reject' | 'build' | 'activate' | 'rollback' | 'retire';
type PolicyAuditAction = MockPolicyBundle['audit'][number]['action'];
/** The backend's TRANSITIONS table (nrc-marketing-api, app/services/policy_bundles.py). */
const POLICY_STEPS: Record<BundleCommand, { from: BundleState[]; to: BundleState; caps: Capability[]; reason: boolean }> = {
  submit: { from: ['DRAFT'], to: 'REVIEW', caps: ['policy:manage'], reason: false },
  return_to_draft: { from: ['REVIEW'], to: 'DRAFT', caps: ['policy:manage', 'policy:approve'], reason: false },
  approve: { from: ['REVIEW'], to: 'APPROVED', caps: ['policy:approve'], reason: false },
  reject: { from: ['REVIEW'], to: 'REJECTED', caps: ['policy:approve'], reason: true },
  build: { from: ['APPROVED'], to: 'APPROVED', caps: ['policy:activate'], reason: false },
  activate: { from: ['READY'], to: 'ACTIVE', caps: ['policy:activate'], reason: true },
  rollback: { from: ['RETIRED'], to: 'ACTIVE', caps: ['policy:activate'], reason: true },
  retire: { from: ['ACTIVE'], to: 'RETIRED', caps: ['policy:activate'], reason: true },
};
const POLICY_AUDIT: Record<BundleCommand, PolicyAuditAction> = {
  submit: 'SUBMIT', return_to_draft: 'RETURN_TO_DRAFT', approve: 'APPROVE', reject: 'REJECT', build: 'BUILD_STARTED', activate: 'ACTIVATE', rollback: 'ROLLBACK', retire: 'RETIRE',
};

/**
 * Simulation storage for policy files: the "signed address" is a fake path the
 * fake fetch catches (see mockFetch), so no file leaves the browser. Only the
 * fact that it arrived is kept.
 */
const SIM_STORAGE = '/__sim/storage/';
const simStored = new Set<string>();
/** The files sent to simulation storage, as links that live only in this tab, so an uploaded video plays back. */
const simFiles = new Map<string, string>();
/** The sample files of the local dummy data (SAMPLE_FILES), by asset id. */
let sampleFiles: Record<string, string> = {};
/** The stored file of an upload when the simulation has it; otherwise a picture standing in for it. */
const storedFile = (assetId: string): string | undefined => simFiles.get(assetId) ?? sampleFiles[assetId];
const simStorageTarget = (uploadId: string) => ({
  url: `${API_PREFIX}${SIM_STORAGE}${uploadId}`, method: 'PUT' as const, headers: { 'Content-Type': 'application/octet-stream' },
  expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
});

function withPolicyUpload(req: MockRequest, fn: (u: NonNullable<MockWorkspace['policy_uploads']>[number]) => Response): Response {
  const denied = needCap(req, 'policy:manage');
  if (denied) return denied;
  const u = (ws(req).policy_uploads ?? []).find((x) => x.upload_id === req.params.uploadId);
  return u ? fn(u) : problem(404, 'NOT_FOUND', 'This upload does not exist.');
}

/* ---------- Picture uploads (NRC-18 on NRC-3) ---------- */

/** As GET /assets/upload-limits answers on staging: PNG and JPEG, 20 MB. */
// As the backend example (contracts/examples/uploads.json): images, and MP4 video up to 100 MB and 90 seconds.
const SIM_UPLOAD_LIMITS: Schemas['UploadLimits'] = {
  image_types: ['image/png', 'image/jpeg'], image_max_bytes: 20_971_520, upload_url_ttl_seconds: 600,
  video_types: ['video/mp4'], video_max_bytes: 104_857_600, video_max_seconds: 90, video_max_long_edge_px: 1920, video_max_short_edge_px: 1080, video_max_fps: 60,
};

const mediaUploads = (req: MockRequest): MockMediaUpload[] => (ws(req).media_uploads ??= []);

function withMediaUpload(req: MockRequest, cap: Capability, fn: (u: MockMediaUpload) => Response): Response {
  const denied = needCap(req, cap);
  if (denied) return denied;
  const u = mediaUploads(req).find((x) => x.asset_id === req.params.id);
  if (!u) return problem(404, 'NOT_FOUND', 'Upload not found.');
  if (cap === 'creative:write' && u.created_by !== req.user.user_id) return problem(403, 'FORBIDDEN', 'Only the person who started this upload can do this.');
  return fn(u);
}

/** As the API derives it on every read: expiry first, then the declaration, then the reference. */
function authorizationStatus(a: MockMediaUpload['authorization']): Schemas['AuthorizationStatus'] {
  if (a.expires_at && a.expires_at <= new Date().toISOString()) return 'EXPIRED';
  if (a.identifiable_person === 'no') return 'NO_PERSON_DECLARED';
  return a.usage_authorization_ref ? 'RECORDED' : 'MISSING';
}

/** The upload as the API sends it; the one-time address only while the file is awaited. */
function uploadRead(u: MockMediaUpload, withTarget = false): Schemas['UploadRead'] {
  return { ...u, authorization: { ...u.authorization, status: authorizationStatus(u.authorization) }, upload: withTarget ? simStorageTarget(u.asset_id) : null };
}

/**
 * One step of the fake inspection. A file whose name contains "sim-reject" is
 * refused as the malware scan would, so a refusal can be tried on purpose.
 */
function inspectStep(u: MockMediaUpload): void {
  if (u.status === 'QUARANTINED') {
    u.status = 'SCANNING';
  } else if (u.status === 'SCANNING') {
    const scan = { engine: 'simulator', simulated: true, scanned_at: new Date().toISOString() };
    if (u.name.includes('sim-reject')) Object.assign(u, { status: 'REJECTED', scan, reason: { code: 'MALWARE_DETECTED', message: 'The malware scan flagged this file.', retryable: false } });
    else Object.assign(u, { status: 'READY', scan, width_px: 1080, height_px: 1080 });
  } else {
    return;
  }
  saveWorkspaces();
}

/** READY uploads, which the library (GET /media) and GET /assets/{id} show. */
const readyUploads = (req: MockRequest): MockMediaUpload[] => mediaUploads(req).filter((u) => u.status === 'READY');

function uploadAsset(req: MockRequest, u: MockMediaUpload): MockAsset {
  return {
    tenant_id: req.tenantId ?? '', asset_id: u.asset_id, creative_id: u.creative_id, origin: 'uploaded', study_id: u.study_id, name: u.name,
    authorization: uploadRead(u).authorization, mime_type: u.mime_type, width_px: u.width_px ?? 1080, height_px: u.height_px ?? 1080,
    size_bytes: u.size_bytes, checksum_sha256: u.checksum_sha256, provider: null, model: null, created_at: u.completed_at ?? u.created_at,
  };
}

function withPolicySource(req: MockRequest, fn: (s: MockPolicySource) => Response): Response {
  const denied = needPolicyReader(req);
  if (denied) return denied;
  const s = (ws(req).policy_sources ?? []).find((x) => x.source.id === req.params.sourceId);
  return s ? fn(s) : problem(404, 'NOT_FOUND', 'This policy source does not exist.');
}

/** The simulation's only server check: items not reviewed yet block approval and activation. */
function recheckPolicyBundle(b: MockPolicyBundle): void {
  const open = [
    ...b.rules.filter((r) => r.node.review_state === 'PROPOSED').map((r) => `rule:${r.rule_id}`),
    ...b.rules.flatMap((r) => r.wordings.filter((w) => w.review_state === 'PROPOSED').map(() => `wording:${r.rule_id}`)),
  ];
  b.issues = [...new Set(open)].map((subject) => ({ code: 'UNREVIEWED_ITEM' as const, subject, message: `[SYNTHETIC] ${subject} has not been reviewed.` }));
}

/** Edits run only on a DRAFT, with policy:manage and the revision the screen showed. */
function withPolicyDraft(req: MockRequest, fn: (b: MockPolicyBundle, now: string) => Response): Response {
  return withPolicyBundle(req, (b) => {
    const denied = needCap(req, 'policy:manage');
    if (denied) return denied;
    const stale = checkRevision(req, b);
    if (stale) return stale;
    if (b.detail.lifecycle_state !== 'DRAFT') {
      return problem(409, 'POLICY_BUNDLE_STATE', 'Only a draft can be edited.', false, { state: b.detail.lifecycle_state, allowed: ['DRAFT'] });
    }
    return fn(b, new Date().toISOString());
  });
}

function editedPolicyBundle(req: MockRequest, b: MockPolicyBundle, now: string): void {
  recheckPolicyBundle(b);
  b.audit.unshift({ id: crypto.randomUUID(), action: 'EDIT', from_state: 'DRAFT', to_state: 'DRAFT', actor: req.user.user_id, reason: null, details: {}, request_id: null, created_at: now });
  Object.assign(b.detail, { revision: b.detail.revision + 1, updated_at: now });
  saveWorkspaces();
}

function policyRuleErrors(b: { rule_id?: string; title?: string; requirement?: string; text?: string; gate?: string; severity?: string; check_type?: string }, isNew: boolean): FieldError[] {
  const errs: FieldError[] = [];
  const need = (k: keyof typeof b, msg: string) => { if (!String(b[k] ?? '').trim()) errs.push({ loc: ['body', k], msg, type: 'value_error' }); };
  if (isNew && !/^[A-Z][A-Z0-9-]{1,39}$/.test(b.rule_id ?? '')) errs.push({ loc: ['body', 'rule_id'], msg: 'Use capital letters, digits and dashes, starting with a letter.', type: 'value_error' });
  need('title', 'Give the rule a title.');
  need('requirement', 'Say what the post must do.');
  if (isNew) need('text', 'Paste the rule as it reads in the policy.');
  return errs;
}

/** Edits and commands name the revision they saw (If-Match): 428 without it, 412 when it moved on. */
function checkRevision(req: MockRequest, b: MockPolicyBundle): Response | null {
  if (!req.ifMatch) return problem(428, 'PRECONDITION_REQUIRED', 'Send the revision you edited (If-Match).');
  if (req.ifMatch !== `"${b.detail.revision}"`) return problem(412, 'VERSION_CONFLICT', 'Someone changed this rulebook. Reload it.', false, { current_revision: b.detail.revision });
  return null;
}

/** Runs `fn` on the rulebook named in the path, after the reader check; 404 when there is none. */
function withPolicyBundle(req: MockRequest, fn: (b: MockPolicyBundle) => Response): Response {
  const denied = needPolicyReader(req);
  if (denied) return denied;
  const b = policyBundlesOf(req).find((x) => x.detail.id === req.params.id);
  return b ? fn(b) : problem(404, 'NOT_FOUND', 'This policy bundle does not exist.');
}

function needCap({ user, tenantId }: MockRequest, cap: Capability) {
  const grant = tenantId ? user.grants[tenantId] : undefined;
  return grant?.capabilities.includes(cap) ? null : problem(403, 'FORBIDDEN', 'Your role does not allow this here.');
}

/* ---------- Post review helpers (NRC-12) ---------- */

type ReviewManifest = ApprovalManifestRead;

/** A visibly fake 64-character hash: the prefix from data.ts, then hex made from the text. */
function fakeHash(prefix: string, text: string): string {
  let h = 0x811c9dc5;
  let out = '';
  for (let i = 0; prefix.length + out.length < 64; i++) {
    for (const ch of `${i}|${text}`) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619) >>> 0;
    out += h.toString(16).padStart(8, '0');
  }
  return (prefix + out).slice(0, 64);
}

/** Facebook Pages and Instagram accounts the review and publish screens may pick (the list of mocks/metaAccounts.ts, without disconnected ones). */
const reviewAccounts = (req: MockRequest): ChannelAccountRead[] => channelAccountsOf(req);

const reviewDecisions = (req: MockRequest, c: MockCreative) => {
  seedApproval(req, c);
  return mockServer.decisions.get(`${req.tenantId}:${c.id}`) ?? [];
};

/** An approval PUBLISH_SIM lists for this post, recorded the first time the post's decisions are asked for. */
function seedApproval(req: MockRequest, c: MockCreative): void {
  const k = `${req.tenantId}:${c.id}`;
  const seed = req.data.PUBLISH_SIM?.approvals.find((a) => a.creative_id === c.id);
  const sim = req.data.REVIEW_SIM;
  if (!seed || !sim || mockServer.seededApprovals.has(k)) return;
  mockServer.seededApprovals.add(k);
  mockServer.decisions.set(k, []);
  const m = reviewManifest(req, c, reviewAccounts(req)[0]?.id ?? null);
  if (m instanceof Response) return;
  const at = Date.now() - seed.hours_ago * 3600_000;
  mockServer.decisions.get(k)!.push({
    key: `seed-${c.id}`, payload: '',
    approval: {
      approval_id: `sim-approval-seed-${c.id.slice(-4)}`, creative_id: c.id, creative_version: c.version, sequence: 1, decision: 'APPROVE',
      manifest_sha256: m.manifest_sha256, manifest: m.manifest, channel_account_ids: coveredAccounts(m.manifest),
      approver_sub: 'sim-reviewer', approver_name: displayName(req, 'sim-reviewer'), approver_roles: ['reviewer'], reason: null, post_for_ad: false, irb: null, adjudications: [], gap_acknowledgements: [],
      permission_policy: { policy: 'approval-permissions-v1', capability: 'approval:decide', approver_roles: ['reviewer'], separation_required: true, validity_days: sim.validity_hours / 24 },
      expires_at: new Date(at + sim.validity_hours * 3600_000).toISOString(), created_at: new Date(at).toISOString(), fresh: null, stale_reasons: [], invalidations: [],
    },
  });
}

/** As the approval gate's MIN_ADJUDICATION_REASON_CHARS (API main, app/schemas/approvals.py). */
const MIN_GAP_NOTE_CHARS = 20;

/** IRB detail limits, as IrbApprovalCreate (API #81, app/schemas/approvals.py). */
const IRB_LIMITS = { reference: 200, board_name: 200, note: 2000 } as const;

/**
 * The "Post for ad?" answer and IRB details of a decision, checked and trimmed as API #81 does
 * (blank becomes null; IRB only with post_for_ad true; post_for_ad only with APPROVE; an IRB date
 * after today's UTC date is 422 irb_date_in_future). irb is null when nothing was filled in.
 */
function adDetailsOf(b: Partial<Schemas['ApprovalCreate']>): { post_for_ad: boolean; irb: Schemas['IrbApproval'] | null } | Response {
  const raw = b as { post_for_ad?: unknown; irb?: unknown };
  if (raw.post_for_ad !== undefined && typeof raw.post_for_ad !== 'boolean') {
    return fieldsProblem([{ loc: ['body', 'post_for_ad'], msg: 'Input should be a valid boolean', type: 'bool_type' }]);
  }
  const postForAd = raw.post_for_ad === true;
  const given = (raw.irb ?? null) as Record<string, unknown> | null;
  if (given !== null && !postForAd) return fieldsProblem([{ loc: ['body'], msg: 'Value error, irb is only allowed with post_for_ad true', type: 'value_error' }]);
  if (postForAd && b.decision !== 'APPROVE') return fieldsProblem([{ loc: ['body'], msg: 'Value error, post_for_ad is only allowed with APPROVE', type: 'value_error' }]);
  if (given === null) return { post_for_ad: postForAd, irb: null };
  const text = (k: keyof typeof IRB_LIMITS): string | null => {
    const v = typeof given[k] === 'string' ? given[k].trim() : '';
    return v || null;
  };
  for (const k of Object.keys(IRB_LIMITS) as (keyof typeof IRB_LIMITS)[]) {
    if ((text(k) ?? '').length > IRB_LIMITS[k]) {
      return fieldsProblem([{ loc: ['body', 'irb', k], msg: `String should have at most ${IRB_LIMITS[k]} characters`, type: 'string_too_long' }]);
    }
  }
  const day = given.approval_date ?? null;
  if (day !== null && (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day))) {
    return fieldsProblem([{ loc: ['body', 'irb', 'approval_date'], msg: 'Value error, must be a calendar date as YYYY-MM-DD', type: 'value_error' }]);
  }
  if (typeof day === 'string' && day > new Date().toISOString().slice(0, 10)) {
    return fieldsProblem([{ loc: ['body', 'irb', 'approval_date'], msg: 'must be on or before the review date (the UTC date of the decision)', type: 'irb_date_in_future' }]);
  }
  const irb = { reference: text('reference'), board_name: text('board_name'), approval_date: day, note: text('note') };
  return { post_for_ad: postForAd, irb: Object.values(irb).every((v) => v === null) ? null : irb };
}
/** Gap codes a person looking at the image may acknowledge (approval_gate.REVIEWABLE_GAPS). */
const REVIEWABLE_GAPS: readonly string[] = ['LOW_OCR_CONFIDENCE'];

/**
 * A run's gaps that name no rule it has a result for, and those a reviewer may acknowledge, each
 * with its id: its code and its place in the run's coverage_gaps (approval_gate.gap_id).
 */
function reviewableGaps(run: ValidationRunRead): { uncovered: number; reviewable: { gap_id: string; code: Schemas['CoverageGapCode']; reason: string }[] } {
  const withResult = new Set(run.rule_results.map((r) => r.rule_id));
  const uncovered = run.coverage_gaps.map((g, i) => ({ g, i })).filter(({ g }) => !g.rule_id || !withResult.has(g.rule_id));
  const reviewable = uncovered.filter(({ g }) => !!g.code && REVIEWABLE_GAPS.includes(g.code))
    .map(({ g, i }) => ({ gap_id: `${g.code}:${i}`, code: g.code!, reason: g.reason }));
  return { uncovered: uncovered.length, reviewable };
}

/** Everyone who wrote a version: they cannot approve it. */
const reviewAuthors = (c: MockCreative): string[] => [...new Set([c.created_by, ...(c.history ?? []).map((v) => v.created_by)].filter((x): x is string => !!x))];

/**
 * What a reviewer would approve for one account, with the reasons it cannot be approved yet. A
 * check that failed blocks; a check that needs a person asks for an adjudication of its rules.
 */
function reviewManifest(req: MockRequest, c: MockCreative, accounts: string | readonly string[] | null, asked?: number): ReviewManifest | Response {
  const sim = req.data.REVIEW_SIM;
  if (!sim) return problem(503, 'MOCK_DATA_MISSING', 'Simulation needs REVIEW_SIM in src/mocks/data.ts.');
  const ids = accounts === null ? [] : typeof accounts === 'string' ? [accounts] : [...accounts];
  const known = reviewAccounts(req);
  if (ids.some((id) => !known.some((a) => a.id === id))) return problem(404, 'NOT_FOUND', 'This channel account does not exist or is not available to you.');
  const accountId = ids[0] ?? null;
  // Two or more accounts make an approval-manifest-v2 (API PR #93); one stays v1, byte for byte.
  const many = ids.length > 1;
  const blockers: ReviewManifest['blockers'] = [];
  const adjudications: ReviewManifest['adjudications_required'] = [];
  const gapsRequired: ReviewManifest['gap_acknowledgements_required'] = [];
  const block = (code: ReviewManifest['blockers'][number]['code'], message: string, kind?: 'brief' | 'text' | 'image', run?: string, account?: string, image?: { asset_id: string; position: number }) =>
    blockers.push({ code, message, input_kind: kind ?? null, validation_run_id: run ?? null, rule_id: null, channel_account_id: account ?? null, ...image });
  if (asked !== undefined && asked !== c.version) block('NOT_CURRENT_VERSION', `Version ${asked} is not the current version. Review version ${c.version}.`);
  const study = (req.data.STUDIES[c.tenant_id] ?? []).find((s) => s.study_id === c.study_id);
  if (study?.recruitment_status !== 'recruiting') block('STUDY_CLOSED', 'The study is closed to recruitment, so this post cannot be approved.');
  if (!accountId) block('PLACEMENT_MISSING', 'Choose the channel account the post goes to. An approval covers that account only.');
  // Every fake draft is a Facebook draft: Instagram takes no PNG and no links, so it cannot go there (#93).
  if (many) {
    for (const id of ids.filter((x) => known.find((a) => a.id === x)?.channel !== 'facebook')) {
      block('ACCOUNT_FORMAT_NOT_SUPPORTED', 'This Facebook draft cannot go to this account. Drop the account, or make a draft for its network.', undefined, undefined, id);
    }
  }

  // Several images (NRC-32, API #100): the version's list, in order; the first is also `asset`.
  const list = mediaListOf(c).asset_ids;
  const several = list.length > 1;
  const asset = several ? findAsset(req, list[0]) : c.asset_id ? findAsset(req, c.asset_id) : undefined;
  // API #95 (NRC-14): a text post is approved on its brief and caption; the caption is the whole post.
  if (c.post_format === 'text') { if (!c.caption?.trim()) block('CAPTION_MISSING', 'A text post needs a caption: the caption is the whole post.', 'text'); }
  else if (!asset) block('IMAGE_MISSING', 'This post has no image yet.', 'image');
  const word = { brief: 'brief', text: 'caption', image: 'image' } as const;
  const validation_runs: ReviewManifest['manifest']['validation_runs'] = [];
  const irbFlags: NonNullable<ReviewManifest['irb_flags']> = [];
  // One image run per listed image when there are several; otherwise the one image, as before.
  const checks: { kind: 'brief' | 'text' | 'image'; image?: { asset_id: string; position: number } }[] = [
    { kind: 'brief' }, { kind: 'text' },
    ...(several ? list.map((asset_id, position) => ({ kind: 'image' as const, image: { asset_id, position } })) : [{ kind: 'image' as const }]),
  ];
  for (const { kind, image } of checks) {
    if ((kind === 'text' && !c.caption) || (kind === 'image' && !asset)) continue;
    const mine = runsFor(req, c).find((r) => r.final.input_kind === kind && r.final.creative_version === c.version && (!image || r.final.asset_id === image.asset_id));
    if (!mine) {
      if (image) block('IMAGE_NOT_VALIDATED', 'This image has no stored validation under the active policy.', kind, undefined, undefined, image);
      else block(kind === 'image' ? 'IMAGE_NOT_VALIDATED' : 'VALIDATION_MISSING', `The ${word[kind]} of this version has no validation yet. Validate the version first.`, kind);
      continue;
    }
    const run = readRun(mine, c);
    // asset_id only on the image runs of a list, so single-image manifests hash as before (#100).
    validation_runs.push({ input_kind: kind, validation_run_id: run.validation_run_id, outcome: run.outcome, input_hash: run.input_hash, policy_bundle_version: run.policy_bundle_version ?? req.data.POLICY_BUNDLE_VERSION, ...(image ? { asset_id: image.asset_id } : {}) });
    const id = run.validation_run_id;
    irbFlags.push({ input_kind: kind, validation_run_id: id, irb_flag: run.irb_flag ?? null });
    const gaps = reviewableGaps(run);
    if (run.state !== 'SUCCEEDED' || !run.outcome) block('VALIDATION_INCOMPLETE', `The ${word[kind]} check is still running.`, kind, id, undefined, image);
    else if (run.outcome === 'FAIL') block('VALIDATION_FAILED', `The ${word[kind]} failed its validation. The creator must fix it and check the new version.`, kind, id, undefined, image);
    else if (gaps.uncovered > gaps.reviewable.length) block('VALIDATION_INCOMPLETE', `Part of the ${word[kind]} could not be checked, and a person cannot clear it here.`, kind, id, undefined, image);
    else if (run.outcome === 'NEEDS_REVIEW') {
      const open = run.rule_results.filter((r) => r.result === 'NEEDS_REVIEW' && !r.mandatory);
      if (!open.length && !gaps.reviewable.length) block('VALIDATION_UNRESOLVED', `The ${word[kind]} check needs a person to look at it, and no rule can be adjudicated here.`, kind, id);
      adjudications.push(...open.map((r) => ({ validation_run_id: id, input_kind: kind, rule_id: r.rule_id, rule_version: r.rule_version, mandatory: r.mandatory, result: r.result })));
      gapsRequired.push(...gaps.reviewable.map((g) => ({ validation_run_id: id, input_kind: kind, ...g })));
    }
  }
  const manifest: ReviewManifest['manifest'] = {
    manifest_schema: many ? 'approval-manifest-v2' : 'approval-manifest-v1',
    creative: { creative_id: c.id, version: c.version, authors: reviewAuthors(c) },
    content: { prompt: c.current_prompt, caption: c.caption, language: 'en', script: null },
    placement: {
      channel: 'facebook', post_format: c.post_format === 'story_image' || c.post_format === 'text' ? c.post_format : 'feed_image', channel_account_id: many ? null : accountId,
      // Left out (not null) in v1, so every recorded v1 hash still matches.
      ...(many ? { channel_accounts: ids.map((id) => ({ channel_account_id: id, channel: known.find((a) => a.id === id)?.channel === 'instagram' ? 'instagram' as const : 'facebook' as const })) } : {}),
      audience: null, site: null, destination_url: null,
    },
    asset: asset ? { asset_id: asset.asset_id, checksum_sha256: asset.checksum_sha256, s3_version_id: null, mime_type: asset.mime_type, size_bytes: asset.size_bytes, width_px: asset.width_px, height_px: asset.height_px } : null,
    study: { study_id: c.study_id, snapshot_id: c.study_snapshot_id ?? study?.snapshot_id ?? 'sim-snapshot', snapshot_version: c.study_snapshot_version ?? study?.version ?? 1 },
    policy: { policy_bundle_id: SIM_POLICY_BUNDLE_ID, version: req.data.POLICY_BUNDLE_VERSION },
    validation_runs,
    media_authorizations: [],
    // Left out (not null) for a single-image post, so its hash stays as before (#100).
    ...(several ? { assets: list.map((id) => findAsset(req, id)).filter((a): a is MockAsset => !!a).map((a) => ({ asset_id: a.asset_id, checksum_sha256: a.checksum_sha256, s3_version_id: null, mime_type: a.mime_type, size_bytes: a.size_bytes, width_px: a.width_px, height_px: a.height_px })) } : {}),
  };
  return {
    creative_id: c.id, creative_version: c.version, manifest, manifest_sha256: fakeHash(sim.hash_prefix, JSON.stringify(manifest)),
    approvable: !blockers.length, blockers, adjudications_required: adjudications, gap_acknowledgements_required: gapsRequired, latest_sequence: reviewDecisions(req, c).length,
    // Outside the manifest and its hash, as in API #121: the notice never makes an approval stale.
    irb_needed: anyIrbNeeded(irbFlags.map((f) => f.irb_flag)), irb_flags: irbFlags,
  };
}

/** Why a recorded approval no longer covers what would be published. */
function reviewStale(req: MockRequest, c: MockCreative, a: ApprovalRead): Schemas['StaleReason'][] {
  const out: Schemas['StaleReason'][] = [];
  if (Date.now() > Date.parse(a.expires_at ?? '')) out.push('EXPIRED');
  if (a.sequence < reviewDecisions(req, c).length) out.push('SUPERSEDED');
  if (a.creative_version !== c.version) out.push('CONTENT_CHANGED');
  // An image added, removed or moved after the approval (#100).
  else if ((a.manifest.assets ?? []).map((x) => x.asset_id).join() !== (mediaListOf(c).asset_ids.length > 1 ? mediaListOf(c).asset_ids : []).join()) out.push('ASSET_CHANGED');
  else {
    const now = reviewManifest(req, c, coveredAccounts(a.manifest, a.channel_account_ids));
    if (!(now instanceof Response) && now.manifest_sha256 !== a.manifest_sha256) out.push('VALIDATION_CHANGED');
  }
  return out;
}

/** A decision as it reads now: an approval says whether it is still fresh and why not. */
function reviewRead(req: MockRequest, c: MockCreative, a: ApprovalRead): ApprovalRead {
  if (a.decision !== 'APPROVE') return a;
  const stale = reviewStale(req, c, a);
  return { ...a, fresh: !stale.length, stale_reasons: stale };
}

/** Where the post stands: the newest decision, whether it still holds, and what happens next. */
function reviewEffective(req: MockRequest, c: MockCreative): EffectiveApproval {
  const latest = reviewDecisions(req, c).at(-1)?.approval;
  const base = { current_version: c.version, blockers: [] as Schemas['ApprovalBlocker'][] };
  if (!latest) {
    const m = reviewManifest(req, c, null);
    const blockers = m instanceof Response ? [] : m.blockers.filter((b) => b.code !== 'PLACEMENT_MISSING');
    return { ...base, state: 'NOT_REVIEWED', approval_id: null, decision_version: null, fresh: false, stale_reasons: [], next_action: blockers.length ? 'RESOLVE_BLOCKERS' : 'REVIEW', blockers };
  }
  const head = { ...base, approval_id: latest.approval_id, decision_version: latest.creative_version };
  if (latest.decision === 'REJECT') return { ...head, state: 'REJECTED', fresh: false, stale_reasons: [], next_action: 'REVISE' };
  if (latest.decision === 'REQUEST_CHANGES') return { ...head, state: 'CHANGES_REQUESTED', fresh: false, stale_reasons: [], next_action: 'REVISE' };
  const stale = reviewStale(req, c, latest);
  return stale.length
    ? { ...head, state: 'STALE', fresh: false, stale_reasons: stale, next_action: 'REVIEW' }
    : { ...head, state: 'APPROVED', fresh: true, stale_reasons: [], next_action: 'DISPATCH' };
}

/* ---------- Review of a checked client post (NRC-40 on API #99) ---------- */

/** The client manifest (approval-manifest-client-v1): the version's report instead of runs, and no prompt. */
function clientManifest(req: MockRequest, p: ClientForReview, accountId: string | null): ReviewManifest | Response {
  const sim = req.data.REVIEW_SIM;
  if (!sim) return problem(503, 'MOCK_DATA_MISSING', 'Simulation needs REVIEW_SIM in src/mocks/data.ts.');
  if (accountId && !reviewAccounts(req).some((a) => a.id === accountId)) return problem(404, 'NOT_FOUND', 'This channel account does not exist or is not available to you.');
  const blockers: ReviewManifest['blockers'] = [];
  const block = (code: ReviewManifest['blockers'][number]['code'], message: string) => blockers.push({ code, message, input_kind: null, validation_run_id: null, rule_id: null });
  const study = (req.data.STUDIES[p.tenant_id] ?? []).find((s) => s.study_id === p.study_id);
  if (study?.recruitment_status !== 'recruiting') block('STUDY_CLOSED', 'The study is closed to recruitment, so this post cannot be approved.');
  if (!accountId) block('PLACEMENT_MISSING', 'Choose the channel account the post goes to. An approval covers that account only.');
  const r = p.report;
  if (!r) block('VALIDATION_MISSING', 'This version has no validation report yet. The creator checks the post first.');
  else if (r.state !== 'SUCCEEDED') block('VALIDATION_INCOMPLETE', 'The check of this version is still running.');
  else if (!r.ready_for_approval) block('VALIDATION_FAILED', 'The validation report did not pass. The creator fixes the post and checks it again.');
  const first = p.version.media.find((m) => m.kind === 'image');
  const asset = first ? findAsset(req, first.asset_id) : undefined;
  const manifest: ReviewManifest['manifest'] = {
    manifest_schema: 'approval-manifest-client-v1',
    creative: { creative_id: p.id, version: p.version.version, authors: [p.created_by] },
    content: { prompt: null, caption: p.version.caption, language: p.version.language, script: null },
    placement: { channel: 'facebook', post_format: p.version.post_format, channel_account_id: accountId, audience: null, site: null, destination_url: null },
    asset: first ? { asset_id: first.asset_id, checksum_sha256: first.checksum_sha256, s3_version_id: first.storage_version_id, mime_type: asset?.mime_type ?? 'image/png', size_bytes: asset?.size_bytes ?? 0, width_px: asset?.width_px ?? 1080, height_px: asset?.height_px ?? 1080 } : null,
    study: { study_id: p.study_id, snapshot_id: study?.snapshot_id ?? null, snapshot_version: r?.study_snapshot_version ?? null },
    policy: { policy_bundle_id: SIM_POLICY_BUNDLE_ID, version: req.data.POLICY_BUNDLE_VERSION },
    validation_runs: [],
    media_authorizations: [],
    validation_report: r && {
      report_id: r.report_id, content_sha256: r.content_sha256, state: r.state, outcome: r.outcome, ready_for_approval: r.ready_for_approval,
      policy_bundle_id: SIM_POLICY_BUNDLE_ID, policy_bundle_version: r.policy_bundle_version, study_snapshot_version: r.study_snapshot_version,
      validation_run_ids: r.components.flatMap((x) => (x.media_checks ?? []).flatMap((m) => (m.validation_run_id ? [m.validation_run_id] : []))),
    },
  };
  return {
    creative_kind: 'client_creative', creative_id: p.id, creative_version: p.version.version, manifest, manifest_sha256: fakeHash(sim.hash_prefix, JSON.stringify(manifest)),
    approvable: !blockers.length, blockers, adjudications_required: [], gap_acknowledgements_required: [], latest_sequence: p.decisions.length,
  };
}

function clientStale(req: MockRequest, p: ClientForReview, a: ApprovalRead): Schemas['StaleReason'][] {
  const out: Schemas['StaleReason'][] = [];
  if (Date.now() > Date.parse(a.expires_at ?? '')) out.push('EXPIRED');
  if (a.sequence < p.decisions.length) out.push('SUPERSEDED');
  if (a.creative_version !== p.version.version) out.push('CONTENT_CHANGED');
  else {
    const now = clientManifest(req, p, a.manifest.placement.channel_account_id);
    if (!(now instanceof Response) && now.manifest_sha256 !== a.manifest_sha256) out.push('VALIDATION_CHANGED');
  }
  return out;
}

function clientRead(req: MockRequest, p: ClientForReview, a: ApprovalRead): ApprovalRead {
  if (a.decision !== 'APPROVE') return a;
  const stale = clientStale(req, p, a);
  return { ...a, fresh: !stale.length, stale_reasons: stale };
}

function clientEffective(req: MockRequest, p: ClientForReview): Schemas['EffectiveApproval'] {
  const latest = p.decisions.at(-1)?.approval;
  const base = { current_version: p.version.version, blockers: [] as Schemas['ApprovalBlocker'][] };
  if (!latest) {
    const m = clientManifest(req, p, null);
    const blockers = m instanceof Response ? [] : m.blockers.filter((b) => b.code !== 'PLACEMENT_MISSING');
    return { ...base, state: 'NOT_REVIEWED', approval_id: null, decision_version: null, fresh: false, stale_reasons: [], next_action: blockers.length ? 'RESOLVE_BLOCKERS' : 'REVIEW', blockers };
  }
  const head = { ...base, approval_id: latest.approval_id, decision_version: latest.creative_version };
  if (latest.decision === 'REJECT') return { ...head, state: 'REJECTED', fresh: false, stale_reasons: [], next_action: 'REVISE' };
  if (latest.decision === 'REQUEST_CHANGES') return { ...head, state: 'CHANGES_REQUESTED', fresh: false, stale_reasons: [], next_action: 'REVISE' };
  const stale = clientStale(req, p, latest);
  return stale.length
    ? { ...head, state: 'STALE', fresh: false, stale_reasons: stale, next_action: 'REVIEW' }
    : { ...head, state: 'APPROVED', fresh: true, stale_reasons: [], next_action: 'DISPATCH' };
}

/** POST /approvals with creative_kind client_creative: the same rules as for a generated post. */
function clientDecide(req: MockRequest, key: string, b: Partial<Schemas['ApprovalCreate']>): Response {
  const p = b.creative_id ? clientForReview(req, b.creative_id) : undefined;
  if (!p) return problem(404, 'NOT_FOUND', 'This post does not exist or is not available to you.');
  const earlier = p.decisions.find((d) => d.key === key);
  if (earlier) {
    return earlier.payload === JSON.stringify(b) ? json(201, clientRead(req, p, earlier.approval)) : problem(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used for a different request.');
  }
  if (!['APPROVE', 'REJECT', 'REQUEST_CHANGES'].includes(b.decision ?? '')) return fieldsProblem([{ loc: ['body', 'decision'], msg: 'Choose a decision.', type: 'missing' }]);
    // As the API (MIN_DECISION_REASON_CHARS): Reject and Request changes need a reason of 10 characters or more.
    if (b.decision !== 'APPROVE' && ((b as { reason?: string | null }).reason ?? '').trim().length < 10) return fieldsProblem([{ loc: ['body'], msg: `Value error, reason of at least 10 characters is required for ${b.decision}`, type: 'value_error' }]);
  const ad = adDetailsOf(b);
  if (ad instanceof Response) return ad;
  if (p.created_by === req.user.user_id) return problem(403, 'SELF_APPROVAL_NOT_ALLOWED', 'You wrote or uploaded part of this content, so you cannot approve it.');
  const m = clientManifest(req, p, b.channel_account_id ?? null);
  if (m instanceof Response) return m;
  if (b.creative_version !== p.version.version || b.manifest_sha256 !== m.manifest_sha256) {
    return problem(409, 'APPROVAL_MANIFEST_MISMATCH', 'The creative changed since you loaded it. Reload and review it again.', false, { manifest_sha256: m.manifest_sha256, current_version: p.version.version });
  }
  if (b.expected_sequence !== m.latest_sequence) return problem(409, 'DECISION_CONFLICT', 'Someone else decided on this creative first. Reload the history.', false, { current_sequence: m.latest_sequence });
  if (b.decision !== 'APPROVE' && !b.reason?.trim()) return fieldsProblem([{ loc: ['body', 'reason'], msg: 'Say what needs to change.', type: 'missing' }]);
  if (b.decision === 'APPROVE' && m.blockers.length) {
    return problem(409, 'APPROVAL_NOT_ALLOWED', 'This creative version cannot be approved yet.', false, {
      blockers: m.blockers, missing_adjudications: [], invalid_adjudications: [], missing_gap_acknowledgements: [], invalid_gap_acknowledgements: [],
    });
  }
  const sim = req.data.REVIEW_SIM!;
  const now = Date.now();
  const approval: ApprovalRead = {
    approval_id: `sim-approval-${crypto.randomUUID().slice(0, 8)}`, creative_kind: 'client_creative', creative_id: p.id, creative_version: p.version.version,
    sequence: m.latest_sequence + 1, decision: b.decision!, manifest_sha256: m.manifest_sha256, manifest: m.manifest,
    approver_sub: req.user.user_id, approver_name: displayName(req, req.user.user_id), approver_roles: req.user.grants[req.tenantId ?? '']?.roles ?? [],
    reason: b.reason?.trim() || null, ...ad, adjudications: [], gap_acknowledgements: [],
    permission_policy: { policy: 'approval-permissions-v1', capability: 'approval:decide', approver_roles: ['reviewer'], separation_required: true, validity_days: sim.validity_hours / 24 },
    expires_at: new Date(now + sim.validity_hours * 3600_000).toISOString(), created_at: new Date(now).toISOString(),
    fresh: null, stale_reasons: [], invalidations: [],
  };
  recordClientDecision(p, { key, payload: JSON.stringify(b), approval });
  return json(201, clientRead(req, p, approval));
}

/** May this approval of a checked post still be published? The same answers as approvalRefusal. */
function clientRefusal(req: MockRequest, p: ClientForReview, approvalId: string): Response | null {
  const approval = p.decisions.find((d) => d.approval.approval_id === approvalId)?.approval;
  if (approval?.decision !== 'APPROVE') {
    return problem(409, 'PUBLICATION_NOT_ALLOWED', 'There is no approval with that id for this post. Get an approval.', false, { reason: 'APPROVAL_NOT_FOUND', approval_id: approvalId });
  }
  const stale = clientStale(req, p, approval);
  return stale.length ? problem(409, 'PUBLICATION_NOT_ALLOWED', 'The approval no longer covers the creative as it is now. Get a new approval.', false,
    { reason: 'APPROVAL_NOT_FRESH', approval_id: approvalId, decision: 'APPROVE', stale_reasons: stale }) : null;
}

/* ---------- Publishing helpers (NRC-14, NRC-49) ---------- */

interface FakePublication { key: string | null; payload: string | null; pub: PublicationRead }

const RESIDUAL_RISK = 'Meta may already show this post. It cannot be withdrawn from this app (removal is not built yet); remove it on the Facebook Page if needed.';

function newAttempt(number: number, trigger: 'create' | 'retry', state: Schemas['PublicationState'], dueAt: string, createdAt: string): Schemas['PublicationAttemptRead'] {
  return {
    attempt_id: crypto.randomUUID(), number, state, trigger, due_at: dueAt, validating_at: null, submitted_at: null, finished_at: null, due_to_submit_ms: null,
    provider_post_id: null, provider_media_id: null, provider_container_id: null, provider_child_ids: [], publish_requested_at: null, provider_trace_id: null, simulated: false, failure_code: null, failure_message: null,
    outcome_source: null, resolved_by: null, resolution_note: null, created_at: createdAt,
  };
}

/** The tenant's publications, newest first. The ones PUBLISH_SIM lists are made the first time they are asked for. */
function publications(req: MockRequest): FakePublication[] {
  const tenant = req.tenantId ?? '';
  const have = mockServer.publications.get(tenant);
  if (have) return have;
  const list: FakePublication[] = [];
  mockServer.publications.set(tenant, list);
  for (const s of req.data.PUBLISH_SIM?.publications ?? []) {
    const c = store(req).get(s.creative_id);
    const approval = c && reviewDecisions(req, c).find((d) => d.approval.decision === 'APPROVE')?.approval;
    if (!c || !approval) continue;
    const at = new Date(Date.now() - s.hours_ago * 3600_000).toISOString();
    const pub = publicationOf(req, approval, { id: s.id, at, publish_now: true, local: null, timezone: null, dispatch_at: at, state: s.state === 'PUBLISHED' ? 'QUEUED' : s.state });
    Object.assign(pub, { state_code: s.state_code, state_message: s.state_message });
    const last = pub.attempts[0];
    if (s.state === 'UNKNOWN') {
      Object.assign(pub, { unknown_since: at, residual_risk: RESIDUAL_RISK });
      Object.assign(last, { state: 'UNKNOWN', validating_at: at, submitted_at: at, failure_code: s.state_code, failure_message: s.state_message });
    } else if (s.state === 'FAILED' || s.state === 'BLOCKED') {
      Object.assign(last, { state: s.state, validating_at: at, finished_at: at, failure_code: s.state_code, failure_message: s.state_message });
      if (s.state === 'FAILED') Object.assign(last, { submitted_at: at });
    }
    list.push({ key: null, payload: null, pub });
  }
  list.sort((a, b) => b.pub.created_at.localeCompare(a.pub.created_at));
  return list;
}

function publicationOf(
  req: MockRequest, a: ApprovalRead,
  o: { id: string; at: string; publish_now: boolean; local: string | null; timezone: string | null; dispatch_at: string; state: Schemas['PublicationState']; account?: string; batch?: string },
): PublicationRead {
  const asset = a.manifest.asset?.asset_id ?? null;
  const several = (a.manifest.assets ?? []).map((x) => x.asset_id);
  const account = o.account ?? coveredAccounts(a.manifest, a.channel_account_ids)[0] ?? '';
  const channel = reviewAccounts(req).find((x) => x.id === account)?.channel === 'instagram' ? 'instagram' : 'facebook';
  return {
    publication_id: o.id, batch_id: o.batch ?? null, creative_id: a.creative_id, creative_version: a.creative_version, approval_id: a.approval_id, approval_manifest_hash: a.manifest_sha256,
    channel_account_id: account, channel, content_type: several.length > 1 ? 'multi_image' : asset ? 'image' : 'text', asset_id: asset,
    asset_ids: several.length > 1 ? several : asset ? [asset] : [],
    state: o.state, state_code: null, state_message: null, version: 1, publish_now: o.publish_now, scheduled_local_time: o.local, timezone: o.timezone,
    dispatch_at: o.dispatch_at, provider_post_id: null, permalink_url: null, simulated: false, published_at: null, unknown_since: null,
    created_by: req.user.user_id, created_at: o.at, updated_at: o.at, cancelled_at: null, residual_risk: null,
    attempts: [newAttempt(1, 'create', o.state, o.dispatch_at, o.at)],
  };
}

/** A sample post's version: 2 until it is first moved or cancelled, then one more each time. */
const sampleVersion = (req: MockRequest, p: MockWorkspace['publications'][number]): number => ws(req).publication_versions?.[p.publication_id] ?? 2;
const raiseSampleVersion = (req: MockRequest, p: MockWorkspace['publications'][number]): number => {
  const w = ws(req);
  const next = sampleVersion(req, p) + 1;
  w.publication_versions = { ...w.publication_versions, [p.publication_id]: next };
  return next;
};

/** A sample-data publication answered in the contract's PublicationRead shape (reschedule's answer). */
function sampleAsRead(p: MockWorkspace['publications'][number], version: number): PublicationRead {
  const local = p.publish_at ? (p.publish_at.length === 16 ? `${p.publish_at}:00` : p.publish_at) : null;
  const first = p.channels[0];
  return {
    publication_id: p.publication_id, batch_id: null, creative_id: p.creative_id, creative_version: p.creative_version, approval_id: `sim-approval-${p.publication_id}`, approval_manifest_hash: '0'.repeat(64),
    channel_account_id: first?.account_id ?? '', channel: first?.channel === 'instagram' ? 'instagram' : 'facebook', content_type: 'text', asset_id: null, asset_ids: [],
    state: 'SCHEDULED', state_code: null, state_message: null, version, publish_now: false, scheduled_local_time: local, timezone: p.timezone,
    dispatch_at: local ? new Date(local).toISOString() : p.created_at, provider_post_id: null, permalink_url: null, simulated: true, published_at: null, unknown_since: null,
    created_by: p.created_by, created_at: p.created_at, updated_at: new Date().toISOString(), cancelled_at: null, residual_risk: null, attempts: [],
  };
}

const publicationRecord = (req: MockRequest, id: string): FakePublication | undefined => publications(req).find((r) => r.pub.publication_id === id);

/** The labelled simulator's answer: PUBLISHED, marked simulated everywhere, with a link that goes nowhere. */
function markSimulatedPublished(p: PublicationRead, attempt: Schemas['PublicationAttemptRead'], postId: string, at: string, source: 'submit' | 'lookup' | 'operator') {
  Object.assign(p, {
    state: 'PUBLISHED', state_code: 'SIMULATED', simulated: true, provider_post_id: postId, permalink_url: `https://simulated-facebook.invalid/posts/${postId}`,
    state_message: 'SIMULATED: PUBLISHING_MODE=simulator (demo fallback). Nothing was posted to Facebook; the post id and link are not real.',
    published_at: at, unknown_since: null, residual_risk: RESIDUAL_RISK,
  });
  Object.assign(attempt, {
    state: 'PUBLISHED', simulated: true, provider_post_id: postId, provider_media_id: '9000000000000002', provider_trace_id: 'simulated',
    finished_at: at, outcome_source: source, failure_code: null, failure_message: null,
  });
}

/**
 * What the worker does when a queued or scheduled publication is due: held while publishing is
 * paused; blocked (nothing sent) when its approval is no longer fresh; otherwise sent to the
 * labelled simulator. Worked out when the publication is read.
 */
function settlePublication(req: MockRequest, rec: FakePublication): PublicationRead {
  const p = rec.pub;
  if ((p.state !== 'QUEUED' && p.state !== 'SCHEDULED') || Date.parse(p.dispatch_at) > Date.now()) return p;
  if (mockServer.publishingPause.get(req.tenantId ?? '')?.tenant_paused) {
    if (p.state_code !== 'PUBLISHING_PAUSED') Object.assign(p, { state_code: 'PUBLISHING_PAUSED', state_message: 'Publishing is paused. It is sent when publishing resumes.' });
    return p;
  }
  const at = new Date().toISOString();
  const last = p.attempts.at(-1)!;
  // A checked client post (API #99) is held to its own approvals, the same way.
  const post = p.creative_kind === 'client_creative' ? clientForReview(req, p.creative_id) : undefined;
  const c = post ? undefined : store(req).get(p.creative_id);
  const approval = (post?.decisions ?? (c ? reviewDecisions(req, c) : [])).find((d) => d.approval.approval_id === p.approval_id)?.approval;
  const stale: Schemas['StaleReason'][] = !approval ? ['SUPERSEDED'] : post ? clientStale(req, post, approval) : reviewStale(req, c!, approval);
  Object.assign(last, { validating_at: at });
  const account = reviewAccounts(req).find((a) => a.id === p.channel_account_id);
  if (stale.length) {
    const message = `The approval is no longer fresh (${stale.join(', ')}). Nothing was sent to Meta.`;
    Object.assign(p, { state: 'BLOCKED', state_code: 'APPROVAL_NOT_FRESH', state_message: message });
    Object.assign(last, { state: 'BLOCKED', finished_at: at, failure_code: 'APPROVAL_NOT_FRESH', failure_message: message });
  } else if (account?.state === 'EXPIRED') {
    // The publish gate runs again before sending: an account whose access expired takes nothing.
    const message = 'Access to this account expired. Reconnect it, then retry.';
    Object.assign(p, { state: 'BLOCKED', state_code: 'ACCOUNT_NOT_PUBLISHABLE', state_message: message });
    Object.assign(last, { state: 'BLOCKED', finished_at: at, failure_code: 'ACCOUNT_NOT_PUBLISHABLE', failure_message: message });
  } else {
    Object.assign(last, { submitted_at: at, due_to_submit_ms: Math.max(0, Date.now() - Date.parse(p.dispatch_at)) });
    markSimulatedPublished(p, last, `104567890123456_9000${Math.floor(Math.random() * 1e12).toString().padStart(12, '0')}`, at, 'submit');
  }
  Object.assign(p, { version: p.version + 1, updated_at: at });
  return p;
}

/** A request the approval guard refuses: the same 409 for create and retry. Null when the approval still holds. */
function approvalRefusal(req: MockRequest, creativeId: string, approvalId: string, kind?: Schemas['CreativeKind'] | null): Response | null {
  if (kind === 'client_creative') {
    const post = clientForReview(req, creativeId);
    return post ? clientRefusal(req, post, approvalId) : problem(404, 'NOT_FOUND', 'Creative or account not found or not visible.');
  }
  const c = store(req).get(creativeId);
  const approval = c && reviewDecisions(req, c).find((d) => d.approval.approval_id === approvalId)?.approval;
  if (!c || approval?.decision !== 'APPROVE') {
    return problem(409, 'PUBLICATION_NOT_ALLOWED', 'There is no approval with that id for this post. Get an approval.', false, { reason: 'APPROVAL_NOT_FOUND', approval_id: approvalId });
  }
  const stale = reviewStale(req, c, approval);
  if (stale.length) {
    return problem(409, 'PUBLICATION_NOT_ALLOWED', 'The approval no longer covers the creative as it is now. Get a new approval.', false,
      { reason: 'APPROVAL_NOT_FRESH', approval_id: approvalId, decision: 'APPROVE', stale_reasons: stale });
  }
  return null;
}

/** A list of accounts as #93 checks it (422): not with the single field too, no repeats, at most 10. */
function accountListProblem(where: 'query' | 'body', ids: readonly string[], one: string | null | undefined): Response | null {
  const loc = [where, 'channel_account_ids'];
  if (ids.length && one) return fieldsProblem([{ loc, msg: 'Send channel_account_id or channel_account_ids, not both.', type: 'value_error' }]);
  if (ids.length > MAX_APPROVAL_ACCOUNTS) return fieldsProblem([{ loc, msg: `List should have at most ${MAX_APPROVAL_ACCOUNTS} items`, type: 'too_long' }]);
  if (new Set(ids).size !== ids.length) return fieldsProblem([{ loc, msg: 'Each account may be listed once.', type: 'value_error' }]);
  return null;
}

interface BatchRefusalRow { channel_account_id: string; reason: string; message: string; publication_id: string | null }
type FakeBatch = typeof mockServer.batches extends Map<string, infer B> ? B : never;
const BATCH_MESSAGES = {
  ACCOUNT_NOT_AVAILABLE: "This account was not found, or you can't publish to it.",
  ACCOUNT_NOT_COVERED: 'The approval does not cover this account. Drop it or get an approval that covers it.',
  PUBLICATION_EXISTS: 'This version already has a publication for that account.',
} as const;

/** A batch as GET /publication-batches/{id} reads it: one publication per account, in order, and every state counted. */
function batchRead(req: MockRequest, rec: FakeBatch): Schemas['PublicationBatchRead'] {
  const items = rec.accounts
    .map((id) => publications(req).find((r) => r.pub.batch_id === rec.batch_id && r.pub.channel_account_id === id))
    .filter((r): r is FakePublication => !!r)
    .map((r) => { const { attempts: _a, residual_risk: _r, ...summary } = settlePublication(req, r); return summary; });
  const counts = Object.fromEntries(PUBLICATION_STATES.map((s) => [s, items.filter((i) => i.state === s).length]));
  return { batch_id: rec.batch_id, creative_id: rec.creative_id, creative_version: rec.creative_version, approval_id: rec.approval_id, created_by: rec.created_by, created_at: rec.created_at, items, counts };
}

/** The contract's POST /publication-batches: every account passes or nothing is made (409 PUBLICATION_BATCH_NOT_ALLOWED). */
/** A missing asset in words: several images need their list (#100), any other image or video its one asset. */
const mediaFieldError = (kind: string): FieldError => (kind === 'multi_image'
  ? { loc: ['body', 'asset_ids'], msg: 'A multi-image post needs its images, in order (2 or more).', type: 'missing' }
  : { loc: ['body', 'asset_id'], msg: 'A post with an image or video needs its asset.', type: 'missing' });

/** The request carries exactly the approved media: the list in its order for several images (#100), else the one image. */
function sameMedia(b: { content_type?: string; asset_id?: string | null; asset_ids?: string[] | null }, a: ApprovalRead): boolean {
  const listed = (a.manifest.assets ?? []).map((x) => x.asset_id);
  if (listed.length > 1) return b.content_type === 'multi_image' && (b.asset_ids ?? []).join() === listed.join();
  return b.content_type !== 'multi_image' && (b.asset_id ?? null) === (a.manifest.asset?.asset_id ?? null);
}

function batchCreate(req: MockRequest): Response {
  const denied = needCap(req, 'publication:manage');
  if (denied) return denied;
  const key = req.idempotencyKey;
  if (!key || !/^[A-Za-z0-9_-]{8,128}$/.test(key)) {
    return fieldsProblem([{ loc: ['header', 'Idempotency-Key'], msg: 'Send an Idempotency-Key of 8 to 128 letters, digits, _ or -.', type: 'missing' }]);
  }
  const b = (req.body ?? {}) as Partial<Schemas['PublicationBatchCreate']>;
  const earlier = [...mockServer.batches.entries()].find(([k, r]) => k.startsWith(`${req.tenantId}:`) && r.key === key)?.[1];
  if (earlier) {
    return earlier.payload === JSON.stringify(b)
      ? json(202, batchRead(req, earlier), { 'Idempotent-Replayed': 'true' })
      : problem(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used for a different request.');
  }
  const c = b.creative_id ? store(req).get(b.creative_id) : undefined;
  if (c?.tenant_id !== req.tenantId) return problem(404, 'NOT_FOUND', 'Creative not found or not visible.');
  const ids = b.channel_account_ids ?? [];
  const errs: FieldError[] = [];
  if (!ids.length) errs.push({ loc: ['body', 'channel_account_ids'], msg: 'List should have at least 1 item', type: 'too_short' });
  if (typeof b.publish_now !== 'boolean') errs.push({ loc: ['body', 'publish_now'], msg: 'Say whether to publish now.', type: 'missing' });
  if (!b.content_type) errs.push({ loc: ['body', 'content_type'], msg: 'Say what kind of post it is.', type: 'missing' });
  else if (b.content_type === 'multi_image' ? (b.asset_ids?.length ?? 0) < 2 : b.content_type !== 'text' && !b.asset_id) errs.push(mediaFieldError(b.content_type));
  if (errs.length) return fieldsProblem(errs);
  const badList = accountListProblem('body', ids, null);
  if (badList) return badList;
  const when = dispatchOf(b);
  if (when instanceof Response) return when;

  // A problem with the approval itself is listed for every account.
  const refuseAll = (reason: string, message: string) => problem(409, 'PUBLICATION_BATCH_NOT_ALLOWED', 'Some accounts cannot take this post. Nothing was created.', false,
    { accounts: ids.map((id) => ({ channel_account_id: id, reason, message, publication_id: null })) });
  const approval = reviewDecisions(req, c).find((d) => d.approval.approval_id === b.approval_id)?.approval;
  if (approval?.decision !== 'APPROVE') return refuseAll('APPROVAL_NOT_FOUND', 'There is no approval with that id for this post. Get an approval.');
  if (reviewStale(req, c, approval).length) return refuseAll('APPROVAL_NOT_FRESH', 'The approval no longer covers the creative as it is now. Get a new approval.');
  if (b.approval_manifest_hash !== approval.manifest_sha256 || b.creative_version !== approval.creative_version || !sameMedia(b, approval)) {
    return refuseAll('APPROVAL_MISMATCH', 'The request does not match what was approved: the version, manifest or media differ.');
  }
  const covered = coveredAccounts(approval.manifest, approval.channel_account_ids);
  const known = reviewAccounts(req);
  const live = publications(req).filter((r) => r.pub.creative_id === c.id && r.pub.creative_version === approval.creative_version && r.pub.state !== 'CANCELLED');
  const refusals = ids.flatMap((id): BatchRefusalRow[] => {
    if (!known.some((a) => a.id === id)) return [{ channel_account_id: id, reason: 'ACCOUNT_NOT_AVAILABLE', message: BATCH_MESSAGES.ACCOUNT_NOT_AVAILABLE, publication_id: null }];
    if (!covered.includes(id)) return [{ channel_account_id: id, reason: 'ACCOUNT_NOT_COVERED', message: BATCH_MESSAGES.ACCOUNT_NOT_COVERED, publication_id: null }];
    const exists = live.find((r) => r.pub.channel_account_id === id);
    return exists ? [{ channel_account_id: id, reason: 'PUBLICATION_EXISTS', message: BATCH_MESSAGES.PUBLICATION_EXISTS, publication_id: exists.pub.publication_id }] : [];
  });
  if (refusals.length) return problem(409, 'PUBLICATION_BATCH_NOT_ALLOWED', 'Some accounts cannot take this post. Nothing was created.', false, { accounts: refusals });

  const list = publications(req);
  const batchId = `sim-batch-${crypto.randomUUID().slice(0, 8)}`;
  let now = Math.max(Date.now(), (Date.parse(list[0]?.pub.created_at ?? '') || 0) + 1);
  for (const id of ids) {
    const pub = publicationOf(req, approval, { id: crypto.randomUUID(), at: new Date(now++).toISOString(), publish_now: b.publish_now === true, ...when, state: b.publish_now ? 'QUEUED' : 'SCHEDULED', account: id, batch: batchId });
    list.unshift({ key: null, payload: null, pub });
  }
  const rec: FakeBatch = {
    key, payload: JSON.stringify(b), batch_id: batchId, creative_id: c.id, creative_version: approval.creative_version, approval_id: approval.approval_id,
    created_by: req.user.user_id, created_at: new Date(now).toISOString(), accounts: [...ids],
  };
  mockServer.batches.set(`${req.tenantId}:${batchId}`, rec);
  logActivity(req, b.publish_now ? 'queued' : 'scheduled', `${c.id} v${c.version} to ${ids.length} accounts`, '/marketing/publications');
  return json(202, batchRead(req, rec));
}

const stateConflict = (p: PublicationRead, action: string, message: string): Response =>
  problem(409, 'PUBLICATION_STATE_CONFLICT', message, false, { state: p.state, action, ...(p.residual_risk ? { residual_risk: p.residual_risk } : {}) });

/** If-Match must name the version the person saw: missing is 428, old is 412 with the current one. */
function versionProblem(req: MockRequest, p: PublicationRead): Response | null {
  const given = /^"?(\d+)"?$/.exec((req.ifMatch ?? '').trim());
  if (!given) return problem(428, 'PRECONDITION_REQUIRED', 'Send If-Match with the version you saw, for example "3".');
  return Number(given[1]) === p.version ? null : problem(412, 'VERSION_CONFLICT', 'This publication changed since you loaded it. Reload it and look again.', false, { current_version: p.version });
}

/** When it is due: now, or a wall-clock time in a zone. A time the zone skips or repeats is refused. */
function dispatchOf(b: { publish_now?: boolean; scheduled_local_time?: string | null; timezone?: string | null }): { local: string | null; timezone: string | null; dispatch_at: string } | Response {
  if (b.publish_now) return { local: null, timezone: null, dispatch_at: new Date().toISOString() };
  if (!b.scheduled_local_time || !b.timezone) {
    return fieldsProblem([{ loc: ['body', b.scheduled_local_time ? 'timezone' : 'scheduled_local_time'], msg: 'Give the local time and the time zone, or publish now.', type: 'missing' }]);
  }
  const z = zonedToUtc(b.scheduled_local_time, b.timezone);
  if ('utc' in z) return { local: b.scheduled_local_time, timezone: b.timezone, dispatch_at: z.utc };
  if (z.problem === 'INVALID_LOCAL_TIME') return fieldsProblem([{ loc: ['body', 'scheduled_local_time'], msg: 'Use a local time such as 2026-12-10T09:30:00.', type: 'datetime_parsing' }]);
  const words = {
    AMBIGUOUS_LOCAL_TIME: 'That time happens twice in this time zone (clocks move back then). Pick another time.',
    NONEXISTENT_LOCAL_TIME: 'That time does not exist in this time zone (clocks move forward then). Pick another time.',
    UNKNOWN_TIME_ZONE: 'That time zone is not known. Choose one from the list.',
  }[z.problem];
  return problem(422, 'SCHEDULE_TIME_INVALID', words, false, { reason: z.problem, ...('candidates' in z ? { candidates_utc: z.candidates } : {}) });
}

function publishingControls(req: MockRequest): Schemas['PublishingControlsRead'] {
  const s = mockServer.publishingPause.get(req.tenantId ?? '');
  return { publishing_mode: 'simulator', global_paused: false, tenant_paused: s?.tenant_paused ?? false, reason: s?.reason ?? null, changed_by: s?.changed_by ?? null, changed_at: s?.changed_at ?? null };
}

/** The contract's POST /publications. The old dummy schedule call (another shape) is answered by the handler that delegates here. */
function publicationCreate(req: MockRequest): Response {
  const denied = needCap(req, 'publication:manage');
  if (denied) return denied;
  const key = req.idempotencyKey;
  if (!key || !/^[A-Za-z0-9_-]{8,128}$/.test(key)) {
    return fieldsProblem([{ loc: ['header', 'Idempotency-Key'], msg: 'Send an Idempotency-Key of 8 to 128 letters, digits, _ or -.', type: 'missing' }]);
  }
  const b = (req.body ?? {}) as Partial<Schemas['PublicationCreate']>;
  // A checked client post (API #99) rests on its own approvals; everything after that is the same.
  const post = b.creative_kind === 'client_creative' ? clientForReview(req, b.creative_id ?? '') : undefined;
  const c = !post && b.creative_kind !== 'client_creative' && b.creative_id ? store(req).get(b.creative_id) : undefined;
  if (!post && c?.tenant_id !== req.tenantId) return problem(404, 'NOT_FOUND', 'Creative or account not found or not visible.');
  const earlier = publications(req).find((r) => r.key === key);
  if (earlier) {
    return earlier.payload === JSON.stringify(b) ? json(202, settlePublication(req, earlier)) : problem(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used for a different request.');
  }
  if (!b.channel_account_id || !reviewAccounts(req).some((a) => a.id === b.channel_account_id)) return problem(404, 'NOT_FOUND', 'Creative or account not found or not visible.');
  const errs: FieldError[] = [];
  if (typeof b.publish_now !== 'boolean') errs.push({ loc: ['body', 'publish_now'], msg: 'Say whether to publish now.', type: 'missing' });
  if (!b.content_type) errs.push({ loc: ['body', 'content_type'], msg: 'Say what kind of post it is.', type: 'missing' });
  else if (b.content_type === 'multi_image' ? (b.asset_ids?.length ?? 0) < 2 : b.content_type !== 'text' && !b.asset_id) errs.push(mediaFieldError(b.content_type));
  if (errs.length) return fieldsProblem(errs);
  // API #95 (NRC-14): a text post goes out as content_type text, and only a text post does.
  if (c && (c.post_format === 'text') !== (b.content_type === 'text')) {
    return problem(409, 'PUBLICATION_NOT_ALLOWED', "The content type does not fit the version's post format: a text post goes out as content_type text, and only a text post does.", false,
      { reason: 'CONTENT_TYPE_MISMATCH', content_type: b.content_type, post_format: c.post_format });
  }
  const refused = post ? clientRefusal(req, post, b.approval_id ?? '') : approvalRefusal(req, c!.id, b.approval_id ?? '');
  if (refused) return refused;
  const approval = (post ? post.decisions : reviewDecisions(req, c!)).find((d) => d.approval.approval_id === b.approval_id)!.approval;
  if (!coveredAccounts(approval.manifest, approval.channel_account_ids).includes(b.channel_account_id)) {
    return problem(409, 'PUBLICATION_NOT_ALLOWED', 'The approval covers a different account or destination. Get an approval for this account.', false,
      { reason: 'APPROVAL_PLACEMENT_MISMATCH', approval_id: approval.approval_id, fields: ['channel_account_id'] });
  }
  if (b.approval_manifest_hash !== approval.manifest_sha256 || b.creative_version !== approval.creative_version || !sameMedia(b, approval)) {
    return problem(409, 'PUBLICATION_NOT_ALLOWED', 'The request does not match what was approved: the version, manifest or media differ.', false, { reason: 'APPROVAL_MISMATCH', approval_id: approval.approval_id });
  }
  const when = dispatchOf(b);
  if (when instanceof Response) return when;
  const list = publications(req);
  // Newest first and never the same millisecond twice, so the keyset page's `before` cannot skip one.
  const now = Math.max(Date.now(), (Date.parse(list[0]?.pub.created_at ?? '') || 0) + 1);
  const pub = {
    ...publicationOf(req, approval, { id: crypto.randomUUID(), at: new Date(now).toISOString(), publish_now: b.publish_now === true, ...when, state: b.publish_now ? 'QUEUED' : 'SCHEDULED', account: b.channel_account_id }),
    ...(post ? { creative_kind: 'client_creative' as const } : {}),
  };
  list.unshift({ key, payload: JSON.stringify(b), pub });
  logActivity(req, b.publish_now ? 'queued' : 'scheduled', `${approval.creative_id} v${approval.creative_version}`, `/marketing/publications/item/${pub.publication_id}`);
  return json(202, pub);
}

const PUBLICATION_STATES: string[] = ['QUEUED', 'SCHEDULED', 'VALIDATING', 'SUBMITTING', 'PROCESSING', 'PUBLISHED', 'FAILED', 'CANCELLED', 'BLOCKED', 'UNKNOWN'];

/** The contract's GET /publications: newest first, filters, keyset paging by `before`. */
function publicationList(req: MockRequest): Response {
  const denied = needCap(req, 'creative:read');
  if (denied) return denied;
  const limit = Number(req.query.get('limit') ?? 50);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) return fieldsProblem([{ loc: ['query', 'limit'], msg: 'Input should be between 1 and 100', type: 'less_than_equal' }]);
  const state = req.query.get('state');
  if (state && !PUBLICATION_STATES.includes(state)) return fieldsProblem([{ loc: ['query', 'state'], msg: 'Not a publication state.', type: 'enum' }]);
  const before = req.query.get('before');
  if (before && Number.isNaN(Date.parse(before))) return fieldsProblem([{ loc: ['query', 'before'], msg: 'Use the next_before of the last page.', type: 'datetime_parsing' }]);
  const rows = publications(req).map((r) => settlePublication(req, r))
    .filter((p) => (!state || p.state === state) && (!req.query.get('creative_id') || p.creative_id === req.query.get('creative_id'))
      && (!req.query.get('channel_account_id') || p.channel_account_id === req.query.get('channel_account_id'))
      && (!before || Date.parse(p.created_at) < Date.parse(before)))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const items = rows.slice(0, limit).map(({ attempts: _a, residual_risk: _r, ...summary }) => summary);
  return json(200, { items, next_before: rows.length > limit ? items[items.length - 1].created_at : null });
}

/** The contract's cancel. Refused once the post may be live. */
function publicationCancel(req: MockRequest, rec: FakePublication): Response {
  const denied = needCap(req, 'publication:manage');
  if (denied) return denied;
  const p = settlePublication(req, rec);
  const stale = versionProblem(req, p);
  if (stale) return stale;
  if (p.state === 'CANCELLED') return json(200, p);
  if (['SUBMITTING', 'PROCESSING', 'UNKNOWN', 'PUBLISHED'].includes(p.state)) return stateConflict(p, 'cancelled', `A ${p.state} publication cannot be cancelled.`);
  const at = new Date().toISOString();
  Object.assign(p.attempts.at(-1)!, { state: 'CANCELLED', finished_at: at });
  Object.assign(p, { state: 'CANCELLED', state_code: null, state_message: null, cancelled_at: at, version: p.version + 1, updated_at: at });
  return json(200, p);
}

/** The contract's reschedule. QUEUED or SCHEDULED only. */
function publicationReschedule(req: MockRequest, rec: FakePublication): Response {
  const denied = needCap(req, 'publication:manage');
  if (denied) return denied;
  const p = settlePublication(req, rec);
  const stale = versionProblem(req, p);
  if (stale) return stale;
  if (p.state !== 'QUEUED' && p.state !== 'SCHEDULED') return stateConflict(p, 'rescheduled', `A ${p.state} publication cannot be rescheduled.`);
  const b = (req.body ?? {}) as Partial<Schemas['PublicationReschedule']>;
  if (typeof b.publish_now !== 'boolean') return fieldsProblem([{ loc: ['body', 'publish_now'], msg: 'Say whether to publish now.', type: 'missing' }]);
  const when = dispatchOf(b);
  if (when instanceof Response) return when;
  const at = new Date().toISOString();
  p.attempts.at(-1)!.due_at = when.dispatch_at;
  Object.assign(p, { state: b.publish_now ? 'QUEUED' : 'SCHEDULED', state_code: null, state_message: null, publish_now: b.publish_now, scheduled_local_time: when.local, timezone: when.timezone, dispatch_at: when.dispatch_at, version: p.version + 1, updated_at: at });
  return json(200, p);
}

/* ---------- Image helpers ---------- */

/** Stands in for a signed link that has expired: the browser cannot draw it. */
const EXPIRED_IMAGE_LINK = 'data:image/png;base64,ZXhwaXJlZA==';

/** Seeded images, the placeholder pictures finished jobs made, and checked uploads. */
/**
 * As the API's GET /media: the finished generated images of this tenant's drafts and the READY uploads,
 * newest first, without removed files. GET /media pages it; PUT media-items checks a list against it.
 */
function mediaLibrary(req: MockRequest) {
  const creatives = [...store(req).values()].filter((c) => c.tenant_id === req.tenantId);
  const finished = [
    // As the API: the version the image was made for, which stays the same after later edits.
    // A later picture can replace a draft's seed image, so the seed still says which version that image was made for.
    ...req.data.ASSETS.filter((a) => a.tenant_id === req.tenantId).map((a) => ({ a, version: madeForVersion(creatives, a.asset_id) ?? madeForVersion(req.data.CREATIVES, a.asset_id) })),
    ...[...mockServer.jobs().values()].filter((j) => j.tenant_id === req.tenantId && j.kind !== 'video_generation' && jobMadeImage(j)).map((j) => ({ a: j.asset, version: j.creative_version })),
  ];
  const generated = finished.flatMap(({ a, version }) => {
    const c = creatives.find((x) => x.id === a.creative_id);
    if (!c || version == null) return [];
    const { download_url, download_url_expires_at } = assetRead(a);
    return [{
      asset_id: a.asset_id, creative_id: a.creative_id, creative_version: version, origin: a.origin, mime_type: a.mime_type, kind: 'image' as const, video: null,
      width_px: a.width_px, height_px: a.height_px, size_bytes: a.size_bytes, created_at: a.created_at,
      created_by: c.created_by, created_by_name: displayName(req, c.created_by), download_url, download_url_expires_at,
    }];
  });
  const uploaded = readyUploads(req).map((u) => {
    const a = uploadAsset(req, u);
    return {
      asset_id: a.asset_id, creative_id: null, creative_version: null, origin: a.origin, study_id: a.study_id, name: a.name, authorization: a.authorization,
      mime_type: a.mime_type, width_px: a.width_px, height_px: a.height_px, size_bytes: a.size_bytes, created_at: a.created_at,
      // As the API's media inspection reports a video (VideoInfo); the simulation has no real file to read.
      kind: a.mime_type.startsWith('video/') ? 'video' as const : 'image' as const,
      video: a.mime_type.startsWith('video/') ? { duration_ms: 24_000, frame_rate: 30, container: 'mp4', video_codec: 'h264', audio_codec: 'aac', has_audio: true, inspector: 'simulation', inspector_version: '1' } : null,
      created_by: u.created_by, created_by_name: displayName(req, u.created_by),
      download_url: storedFile(a.asset_id) ?? placeholderImage(a.width_px, a.height_px, u.name, 'Simulation upload'), download_url_expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    };
  });
  return [...generated, ...uploaded].filter((m) => !archivedAssets.has(`${req.tenantId}:${m.asset_id}`))
    .sort((x, y) => y.created_at.localeCompare(x.created_at));
}

/** The image list of a version (NRC-32, API PR #100), stored by revision like creative_media_items. */
const mediaListKey = (c: MockCreative, version = c.version): string => `${c.tenant_id}:${c.id}:${version}`;
function mediaListOf(c: MockCreative, version = c.version): Schemas['MediaItemsRead'] {
  return mockServer.mediaItems.get(mediaListKey(c, version)) ?? { creative_id: c.id, creative_version: version, revision: 0, asset_ids: [], set_by: null, set_at: null };
}


function findAsset(req: MockRequest, assetId: string): MockAsset | undefined {
  const mine = (a: MockAsset) => a.asset_id === assetId && a.tenant_id === req.tenantId;
  return req.data.ASSETS.find(mine)
    ?? [...mockServer.jobs().values()].filter(jobMadeImage).map((j) => j.asset).find(mine)
    ?? readyUploads(req).map((u) => uploadAsset(req, u)).find(mine)
    ?? convertedAssets.get(`${req.tenantId}:${assetId}`);
}

const JOB_DONE_MS = 3200;
/** How long a stop request stays CANCEL_REQUESTED before the fake worker confirms it. */
const JOB_CANCEL_MS = 1200;

/** The job ran to the end without being stopped, so its placeholder picture exists. */
/**
 * POST /creative-jobs for a video (NRC-10), checked in the order of PR #108's check_options:
 * length and shape are required, then the model's lengths, sound and shapes, then the per-clip
 * cost cap. It ends with the sample video of the local dummy data.
 */
function startVideoJob(req: MockRequest, c: { id: string; tenant_id: string; version: number }, key: string, payload: string): Response {
  const b = req.body as { model?: string; duration_seconds?: number | null; aspect_ratio?: string | null; audio?: boolean | null };
  const list = nrc10VideoModels.video_models.body;
  const invalid = (message: string, details: Record<string, unknown>) => problem(422, 'GENERATION_REQUEST_INVALID', message, false, details);
  const model = b.model ? list.items.find((m) => m.model === b.model) : list.items.find((m) => m.is_default);
  if (!model) return invalid('This model is not enabled.', { reason: 'MODEL_NOT_ENABLED' });
  if (b.duration_seconds == null) return invalid('A video needs duration_seconds.', { reason: 'VIDEO_OPTION_MISSING', field: 'duration_seconds' });
  if (b.aspect_ratio == null) return invalid('A video needs aspect_ratio.', { reason: 'VIDEO_OPTION_MISSING', field: 'aspect_ratio' });
  const s = model.duration.allowed_seconds;
  const lengthOk = model.duration.is_fixed_list ? s.includes(b.duration_seconds) : b.duration_seconds >= (s[0] ?? 0) && b.duration_seconds <= (s[s.length - 1] ?? 0);
  if (!lengthOk) return invalid('This model does not make clips of that length.', { reason: 'DURATION_NOT_ALLOWED', allowed_seconds: s });
  const audio = !!b.audio;
  if (audio && model.audio === 'none') return invalid('This model cannot add sound.', { reason: 'AUDIO_NOT_SUPPORTED' });
  if (!model.aspect_ratios.includes(b.aspect_ratio)) return invalid('This model does not offer that aspect ratio.', { reason: 'ASPECT_RATIO_NOT_SUPPORTED', aspect_ratios: model.aspect_ratios });
  const perSecond = Number(audio ? model.usd_per_second_with_audio : model.usd_per_second);
  if (perSecond * b.duration_seconds > Number(list.max_cost_usd_per_clip)) {
    return invalid('This clip would cost more than the per-clip limit.', { reason: 'COST_ABOVE_LIMIT', max_seconds: audio ? model.max_seconds_under_cap_with_audio : model.max_seconds_under_cap });
  }
  const id = crypto.randomUUID();
  const suffix = id.slice(0, 8);
  const [w, h] = b.aspect_ratio === '16:9' ? [1280, 720] : b.aspect_ratio === '1:1' ? [720, 720] : [720, 1280];
  const assetId = `sim-video-${suffix}`;
  // The clip plays back as the local sample video, when the dummy data has one.
  const sample = Object.values(sampleFiles)[0];
  if (sample) simFiles.set(assetId, sample);
  const job: MockJob = {
    job_id: id, tenant_id: c.tenant_id, creative_id: c.id, creative_version: c.version, started_ms: Date.now(),
    kind: 'video_generation', video: { duration_seconds: b.duration_seconds, aspect_ratio: b.aspect_ratio, audio },
    asset: {
      tenant_id: c.tenant_id, asset_id: assetId, creative_id: c.id, origin: 'generated', mime_type: 'video/mp4',
      width_px: w, height_px: h, size_bytes: 1_934_305, checksum_sha256: suffix.padEnd(64, '0'), provider: 'simulation', model: model.model,
      created_at: new Date(Date.now() + JOB_DONE_MS).toISOString(),
    },
  };
  mockServer.jobs().set(id, job);
  mockServer.saveJobs();
  mockServer.idempotency.set(`${req.tenantId}:job:${key}`, { payload, id });
  return json(202, { job_id: id, state: 'QUEUED' });
}

const jobMadeImage = (j: MockJob): boolean => j.cancel_requested_ms === undefined && Date.now() - j.started_ms >= JOB_DONE_MS;

/** The clip's options on a job read (PR #108): null on image jobs. */
const clipOf = (j: MockJob) => ({
  duration_seconds: j.video?.duration_seconds ?? null, audio: j.video ? j.video.audio : null, aspect_ratio: j.video?.aspect_ratio ?? null,
});
// The generated JobKind lists image_generation only until PR #108 merges; the web reads kind as text.
const kindOf = (j: MockJob) => (j.kind ?? 'image_generation') as Schemas['JobRead']['kind'];

function readJob(j: MockJob): Schemas['JobRead'] {
  return { ...readJobBase(j), kind: kindOf(j), ...clipOf(j) };
}

function readJobBase(j: MockJob): Schemas['JobRead'] {
  const t = Date.now() - j.started_ms;
  if (j.cancel_requested_ms !== undefined) {
    const confirmed = Date.now() - j.cancel_requested_ms >= JOB_CANCEL_MS;
    return {
      job_id: j.job_id, kind: 'image_generation', creative_id: j.creative_id, creative_version: j.creative_version,
      state: confirmed ? 'CANCELLED' : 'CANCEL_REQUESTED', stage: null, provider_request_id: `sim-${j.job_id.slice(8)}`,
      failure_code: null, failure_message: null, result_asset_id: null,
      created_at: new Date(j.started_ms).toISOString(),
      updated_at: new Date(confirmed ? j.cancel_requested_ms + JOB_CANCEL_MS : j.cancel_requested_ms).toISOString(),
      completed_at: confirmed ? new Date(j.cancel_requested_ms + JOB_CANCEL_MS).toISOString() : null,
    };
  }
  const [state, stage] = t < 600 ? (['QUEUED', null] as const)
    : t < 1500 ? (['RUNNING', 'submitting'] as const)
      : t < JOB_DONE_MS ? (['WAITING_PROVIDER', 'waiting_provider'] as const)
        : (['SUCCEEDED', 'stored'] as const);
  const done = state === 'SUCCEEDED';
  return {
    job_id: j.job_id, kind: 'image_generation', creative_id: j.creative_id, creative_version: j.creative_version,
    state, stage, provider_request_id: `sim-${j.job_id.slice(8)}`, failure_code: null, failure_message: null,
    result_asset_id: done ? j.asset.asset_id : null,
    created_at: new Date(j.started_ms).toISOString(),
    updated_at: new Date(Math.min(Date.now(), j.started_ms + JOB_DONE_MS)).toISOString(),
    completed_at: done ? new Date(j.started_ms + JOB_DONE_MS).toISOString() : null,
  };
}

/** The same rule the real API applies: only a brief that passed for this exact version may be generated. */
function eligibilityOf(req: MockRequest, c: MockCreative, version = c.version): Schemas['GenerationEligibility'] {
  const base = { creative_id: c.id, creative_version: version, policy_bundle_version: req.data.POLICY_BUNDLE_VERSION, validation_run_id: null };
  const no = (reason: Schemas['EligibilityReason'], message: string) => ({ ...base, eligible: false, reason, message });
  if (version !== c.version) return no('STALE_VERSION', 'A newer version of the draft exists. Validate and generate that one.');
  const study = (req.data.STUDIES[c.tenant_id] ?? []).find((st) => st.study_id === c.study_id);
  if (study?.recruitment_status !== 'recruiting') return no('STUDY_CLOSED', 'The study is closed to recruitment.');
  const run = runsFor(req, c).find((r) => r.final.input_kind === 'brief' && r.final.creative_version === c.version);
  const now = run ? readRun(run, c) : null;
  if (now?.state !== 'SUCCEEDED' || !now.outcome) return no('NOT_VALIDATED', 'Validate the brief for this version before generating.');
  if (now.outcome === 'FAIL') return no('VALIDATION_FAILED', 'The brief failed validation. Fix and revalidate.');
  if (now.outcome === 'NEEDS_REVIEW') return no('NEEDS_REVIEW', 'The brief needs a person to review it before generating.');
  // A frontend proposal: words on the image are checked too before they are drawn (no backend branch does this yet).
  if (c.image_text) {
    const wordsRun = runsFor(req, c).find((r) => r.final.input_kind === 'image_text' && r.final.creative_version === c.version);
    const words = wordsRun ? readRun(wordsRun, c) : null;
    if (words?.state !== 'SUCCEEDED' || !words.outcome) return no('NOT_VALIDATED', 'Validate the text on the image for this version before generating.');
    if (words.outcome === 'FAIL') return no('VALIDATION_FAILED', 'The text on the image failed validation. Fix and revalidate.');
    if (words.outcome === 'NEEDS_REVIEW') return no('NEEDS_REVIEW', 'The text on the image needs a person to review it before generating.');
  }
  const passed = c.image_text ? 'The brief and the text on the image passed' : 'The brief passed';
  return { ...base, eligible: true, reason: 'ELIGIBLE', message: `${passed} validation against the placeholder rules.`, validation_run_id: now.validation_run_id };
}

/**
 * What the fake validator says about any picture: it passes. Nothing is
 * inspected; the simulation lets images pass so the steps after validation
 * (such as sending the post for review) can be tried.
 */
/** A video run's result: Firoz's own sample (contracts/examples/nrc9.json, a spoken claim at 0:04 and an unexamined stretch). */
const VIDEO_RESULT: Pick<ValidationRunRead, 'outcome' | 'gates' | 'rule_results' | 'findings' | 'coverage_gaps' | 'video_coverage'> = (() => {
  const b = nrc9.video_validation_run_fail_spoken_claim.body as unknown as ValidationRunRead;
  return { outcome: b.outcome, gates: b.gates, rule_results: b.rule_results, findings: b.findings, coverage_gaps: b.coverage_gaps, video_coverage: b.video_coverage };
})();

const IMAGE_RESULT: Pick<ValidationRunRead, 'outcome' | 'gates' | 'rule_results' | 'findings' | 'coverage_gaps'> = {
  outcome: 'PASS',
  gates: [{ gate: 'media', outcome: 'PASS' }],
  rule_results: [{ rule_id: 'SIM-IMG-1', rule_version: 1, mandatory: false, result: 'PASS', reason: null }],
  findings: [],
  coverage_gaps: [],
};

/** The image check with words read below the OCR confidence floor: a person must look (PR 70). */
const IMAGE_LOW_OCR_RESULT: typeof IMAGE_RESULT = {
  ...IMAGE_RESULT,
  outcome: 'NEEDS_REVIEW',
  gates: [{ gate: 'media', outcome: 'NEEDS_REVIEW' }],
  coverage_gaps: [{ rule_id: null, code: 'LOW_OCR_CONFIDENCE', reason: '2 words on the image were read below the minimum OCR confidence (simulation). Look at the image to confirm what they say.' }],
};

/**
 * The image check pointing to two areas of the picture (9 Dec 2026), as the real image validator
 * (NRC-8) sends them: image_region as fractions of the image from its top-left corner, with
 * region_source. One area read by OCR (exact), one estimated by the vision model (approximate).
 */
const IMAGE_REGIONS_RESULT: typeof IMAGE_RESULT = {
  outcome: 'NEEDS_REVIEW',
  gates: [{ gate: 'media', outcome: 'NEEDS_REVIEW' }],
  rule_results: [{ rule_id: 'SIM-IMG-1', rule_version: 1, mandatory: false, result: 'FAIL', reason: null }],
  findings: [
    {
      rule_id: 'SIM-IMG-1', rule_version: 1, severity: 'minor', needs_human_decision: true,
      explanation: 'Words on the image put emphasis on payment (simulation finding).',
      source: { source_id: 'SIM-SOURCE', clause: 'Sim 4.2 (simulation)', excerpt: '[Placeholder clause text]' },
      text_span: null, image_region: { x: 0.08, y: 0.06, width: 0.42, height: 0.12 }, region_source: 'ocr',
      offending_excerpt: 'Paid study', suggested_correction: 'Use the approved compensation wording from the study facts.',
    },
    {
      rule_id: 'SIM-IMG-1', rule_version: 1, severity: 'minor', needs_human_decision: true,
      explanation: 'A shape in the picture may look like a medical device (simulation finding).',
      source: { source_id: 'SIM-SOURCE', clause: 'Sim 4.2 (simulation)', excerpt: '[Placeholder clause text]' },
      text_span: null, image_region: { x: 0.55, y: 0.5, width: 0.3, height: 0.32 }, region_source: 'model_estimate',
      offending_excerpt: null, suggested_correction: null,
    },
  ],
  coverage_gaps: [],
};

/** The asset with a short-lived link: a labelled placeholder picture, clearly not a real image (generated or uploaded). */
function assetRead(a: MockAsset) {
  const { tenant_id: _tenant, ...asset } = a;
  return {
    ...asset,
    download_url: storedFile(a.asset_id) ?? placeholderImage(a.width_px, a.height_px, undefined, a.origin === 'uploaded' ? 'Not a real uploaded image' : undefined),
    download_url_expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
  };
}

function placeholderImage(w: number, h: number, caption = 'Simulation image', note = 'Not a real generated image') {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`
    + '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#dbe7f3"/><stop offset="1" stop-color="#eef2e6"/></linearGradient></defs>'
    + `<rect width="${w}" height="${h}" fill="url(#g)"/>`
    + `<rect x="${w * 0.12}" y="${h * 0.55}" width="${w * 0.76}" height="${h * 0.22}" rx="24" fill="#ffffff" opacity="0.8"/>`
    + `<text x="50%" y="${h * 0.64}" text-anchor="middle" font-family="sans-serif" font-size="${w * 0.045}" fill="#334155">${caption.replace(/[<&>]/g, '')}</text>`
    + `<text x="50%" y="${h * 0.71}" text-anchor="middle" font-family="sans-serif" font-size="${w * 0.03}" fill="#64748b">${note.replace(/[<&>]/g, '')}</text>`
    + '</svg>';
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** API #122's balance fields, worked out the way its hourly reconciliation does: a $1.00 safety reserve, and a console figure older than 2 days is stale. */
const SIM_SAFETY_RESERVE = '1.00';
function withReconciliation<B extends Balance | null>(b: B): B {
  if (!b) return b;
  if (b.amount == null || b.source === 'UNAVAILABLE') return { ...b, safety_reserve: SIM_SAFETY_RESERVE, available_to_spend: null, stale: null, snapshot_age_seconds: null, reconciled_at: null, unconfirmed_since_snapshot: 0 };
  const left = toMicros(b.amount) - toMicros(b.reserved) - toMicros(SIM_SAFETY_RESERVE);
  const age = b.as_of ? Math.max(0, Math.floor((Date.now() - Date.parse(b.as_of)) / 1000)) : null;
  return {
    ...b, safety_reserve: SIM_SAFETY_RESERVE, available_to_spend: fromMicros(left < 0n ? 0n : left),
    stale: b.stale ?? (b.source === 'SNAPSHOT'), snapshot_age_seconds: age, reconciled_at: b.reconciled_at ?? b.as_of, unconfirmed_since_snapshot: b.unconfirmed_since_snapshot ?? 0,
  };
}

/** API #122's monthly allocation of the request's organisation, from its balance. */
function allocationOf(req: MockRequest) {
  const u = req.data.USAGE?.[req.tenantId ?? ''];
  const a = u?.balance?.allocation ?? null;
  const now = new Date();
  return {
    amount: a?.allocated ?? null, period: 'MONTH', period_start: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString(),
    billed: a?.confirmed_used ?? sumMoney((u?.attempts ?? []).map((x) => x.confirmed).filter((v): v is string => v != null)),
    reserved: a?.reserved ?? u?.balance?.reserved ?? '0.00', remaining: a?.remaining ?? null,
    set_by: u?.allocation_set?.by ?? null, set_at: u?.allocation_set?.at ?? null,
  };
}

/** Attempts per page of the usage list (NRC-44). */
const USAGE_PAGE = 8;

/* ---------- Workspace helpers ---------- */

const ws = (req: MockRequest) => workspaceFor(req.tenantId ?? '', req.data.WORKSPACE);

/** Review requests this queue made; the sample requests of the dummy data are left as they are. */
const QUEUED_PREFIX = 'sim-review-';

/**
 * The parts a version needs passed before review, as Dinesh's NRC-12 gate rules list them:
 * the brief always, the caption when there is one, the image for an image post. The words on
 * the image are added when the version has them (our proposal). The newest run of each part
 * for this exact version must have finished with PASS, and the study must be recruiting.
 * Returns the brief run, or null while the version is not ready.
 */
function readyForReview(req: MockRequest, c: MockCreative): string | null {
  const study = (req.data.STUDIES[c.tenant_id] ?? []).find((st) => st.study_id === c.study_id);
  if (study?.recruitment_status !== 'recruiting') return null;
  const needed: (MockTextKind | 'image')[] = [
    'brief', ...(c.image_text?.trim() ? ['image_text' as const] : []),
    ...(c.caption?.trim() ? ['text' as const] : []), ...(c.post_format.endsWith('image') ? ['image' as const] : []),
  ];
  const runs = runsFor(req, c);
  let briefRun: string | null = null;
  for (const kind of needed) {
    const run = runs.find((r) => r.final.input_kind === kind && r.final.creative_version === c.version
      && (kind !== 'image' || r.final.asset_id === c.asset_id));
    const read = run ? readRun(run, c) : null;
    if (read?.state !== 'SUCCEEDED' || read.outcome !== 'PASS') return null;
    if (kind === 'brief') briefRun = read.validation_run_id;
  }
  return briefRun;
}

/**
 * The reviewer queue (NRC-23) as the tickets describe it, worked out whenever it is read:
 * a draft whose current version passed every required check is waiting for review by itself
 * (NRC-12's next action REVIEW), with no "submit" step. A request made here for an older
 * version is out of date once the draft moved on. A frontend proposal: the backend has no
 * list of drafts ready for review yet (config/inDevelopment.ts, reviewQueue).
 */
function syncReviewQueue(req: MockRequest) {
  const queue = ws(req).approvals;
  let changed = false;
  for (const c of store(req).values()) {
    if (c.tenant_id !== req.tenantId) continue;
    for (const a of queue) {
      if (!a.approval_id.startsWith(QUEUED_PREFIX) || a.creative_id !== c.id || a.creative_version === c.version) continue;
      if (a.state !== 'PENDING' && a.state !== 'APPROVED') continue;
      a.state = 'STALE';
      a.reason = `The draft changed to version ${c.version} after version ${a.creative_version} went to review. The new version goes to review once all its checks pass.`;
      a.validation = { ...a.validation, is_current: false };
      changed = true;
    }
    if (queue.some((a) => a.creative_id === c.id && a.creative_version === c.version)) continue;
    const briefRun = readyForReview(req, c);
    if (!briefRun) continue;
    const study = (req.data.STUDIES[c.tenant_id] ?? []).find((st) => st.study_id === c.study_id);
    queue.unshift({
      approval_id: `${QUEUED_PREFIX}${crypto.randomUUID().slice(0, 8)}`, creative_id: c.id, creative_version: c.version,
      study_title: study?.study_title ?? c.study_id, caption: c.caption ?? '', prompt: c.current_prompt,
      channel_label: `${c.channel === 'instagram' ? 'Instagram' : 'Facebook'} · ${c.post_format === 'text' ? 'Text post' : 'Feed image'}`,
      submitted_by: c.created_by, submitted_at: new Date().toISOString(), due_at: null, state: 'PENDING',
      validation: { outcome: 'PASS', is_current: true, run_id: briefRun, open_findings: 0 },
      decided_by: null, decided_at: null, reason: null,
    });
    ws(req).activity.unshift({
      id: crypto.randomUUID(), at: new Date().toISOString(), actor: displayName(req, c.created_by) ?? c.created_by,
      action: 'sent for review', target: `${c.id} v${c.version}`, href: '/marketing/approvals',
    });
    changed = true;
  }
  if (changed) saveWorkspaces();
}

/**
 * A decision recorded on the review page (POST /approvals) as the queue shows it: the entry for that
 * version moves to its decision, as in the real API, where both read one store.
 */
function queueDecision(req: MockRequest, c: MockCreative, approval: ApprovalRead) {
  syncReviewQueue(req);
  const queue = ws(req).approvals;
  let entry = queue.find((a) => a.creative_id === c.id && a.creative_version === approval.creative_version);
  if (!entry) {
    const study = (req.data.STUDIES[c.tenant_id] ?? []).find((st) => st.study_id === c.study_id);
    entry = {
      approval_id: approval.approval_id, creative_id: c.id, creative_version: approval.creative_version,
      study_title: study?.study_title ?? c.study_id, caption: c.caption ?? '', prompt: c.current_prompt,
      channel_label: `${c.channel === 'instagram' ? 'Instagram' : 'Facebook'} · ${c.post_format === 'text' ? 'Text post' : 'Feed image'}`,
      submitted_by: c.created_by, submitted_at: c.updated_at, due_at: null, state: 'PENDING',
      validation: { outcome: 'PASS', is_current: true, run_id: readyForReview(req, c) ?? '', open_findings: 0 },
      decided_by: null, decided_at: null, reason: null,
    };
    queue.unshift(entry);
  }
  entry.approval_id = approval.approval_id;
  entry.state = approval.decision === 'APPROVE' ? 'APPROVED' : approval.decision === 'REJECT' ? 'REJECTED' : 'CHANGES_REQUESTED';
  entry.decided_by = approval.approver_sub;
  entry.decided_at = approval.created_at;
  entry.reason = approval.reason;
  entry.post_for_ad = approval.decision === 'APPROVE' && approval.post_for_ad;
  logActivity(req, entry.state === 'APPROVED' ? 'approved' : entry.state === 'REJECTED' ? 'rejected' : 'requested changes on', `${c.id} v${approval.creative_version}`, `/marketing/approvals/post/${encodeURIComponent(c.id)}`);
}

/**
 * The posts PUBLISH_SIM approves are approved in the queue too, as in the real API, where both read
 * one store: Schedule a post (planner) lists them, and their Publish page can send them. Added once,
 * quietly (no activity entry), only while the approval still holds.
 */
function queueSeededApprovals(req: MockRequest) {
  const queue = ws(req).approvals;
  let changed = false;
  for (const seed of req.data.PUBLISH_SIM?.approvals ?? []) {
    const c = [...store(req).values()].find((x) => x.id === seed.creative_id && x.tenant_id === req.tenantId);
    if (!c) continue;
    const effective = reviewEffective(req, c);
    const approval = reviewDecisions(req, c).find((d) => d.approval.approval_id === effective.approval_id)?.approval;
    if (effective.state !== 'APPROVED' || !effective.fresh || !approval) continue;
    if (queue.some((a) => a.approval_id === approval.approval_id)) continue;
    const study = (req.data.STUDIES[c.tenant_id] ?? []).find((st) => st.study_id === c.study_id);
    queue.unshift({
      approval_id: approval.approval_id, creative_id: c.id, creative_version: approval.creative_version,
      study_title: study?.study_title ?? c.study_id, caption: c.caption ?? '', prompt: c.current_prompt,
      channel_label: `${c.channel === 'instagram' ? 'Instagram' : 'Facebook'} · Feed image`,
      submitted_by: c.created_by, submitted_at: approval.created_at, due_at: null, state: 'APPROVED',
      validation: { outcome: 'PASS', is_current: true, run_id: readyForReview(req, c) ?? '', open_findings: 0 },
      decided_by: approval.approver_sub, decided_at: approval.created_at, reason: approval.reason,
    });
    changed = true;
  }
  if (changed) saveWorkspaces();
}

function logActivity(req: MockRequest, action: string, target: string, href: string | null) {
  ws(req).activity.unshift({ id: crypto.randomUUID(), at: new Date().toISOString(), actor: req.user.display_name, action, target, href });
  saveWorkspaces();
}

/** Every draft of the tenant as a list row, working out runs and reviews in one pass (the list can hold thousands). */
function draftSummaries(req: MockRequest): DraftSummary[] {
  const latestRun = new Map<string, MockValidationRun>();
  for (const r of mockServer.runs(req.data.VALIDATION_RUNS).values()) {
    if (r.tenant_id !== req.tenantId) continue;
    const seen = latestRun.get(r.creative_id);
    if (!seen || r.started_ms > seen.started_ms) latestRun.set(r.creative_id, r);
  }
  const latestApproval = new Map<string, MockWorkspace['approvals'][number]>();
  for (const a of ws(req).approvals) {
    const seen = latestApproval.get(a.creative_id);
    if (!seen || a.submitted_at > seen.submitted_at) latestApproval.set(a.creative_id, a);
  }
  return [...store(req).values()]
    .filter((c) => c.tenant_id === req.tenantId)
    .map((c) => draftSummary(req, c, latestRun.get(c.id) ?? null, latestApproval.get(c.id)));
}

/**
 * Which views of the Publications page a post is in. A post handed off to
 * post by hand needs a person, so it is also under Needs attention, while it
 * stays under Upcoming or History by its own state.
 */
function publicationViews(p: Publication): PublicationView[] {
  const byHand = p.channels.some((c) => c.state === 'MANUAL');
  const views: PublicationView[] = [];
  if (p.state === 'SCHEDULED' || p.state === 'QUEUED' || p.state === 'PROCESSING') views.push('upcoming');
  if (p.state === 'PUBLISHED' || p.state === 'CANCELLED') views.push('history');
  if (byHand || ['FAILED', 'PARTIAL', 'UNKNOWN', 'BLOCKED', 'MANUAL'].includes(p.state)) views.push('attention');
  return views;
}

/** Status of a draft for the drafts list: its latest validation and review. */
function draftSummary(req: MockRequest, c: MockCreative, latest: MockValidationRun | null = runsFor(req, c)[0] ?? null,
  approval: MockWorkspace['approvals'][number] | undefined = ws(req).approvals.filter((a) => a.creative_id === c.id).sort((a, b) => b.submitted_at.localeCompare(a.submitted_at))[0]): DraftSummary {
  const run = latest ? readRun(latest, c) : null;
  const validation = !run ? 'NOT_RUN'
    : ['QUEUED', 'RUNNING', 'WAITING_PROVIDER'].includes(run.state) ? 'RUNNING'
      : !run.is_current ? 'STALE'
        : run.outcome ?? 'NOT_RUN';
  const review = !approval ? 'NOT_SUBMITTED' : approval.creative_version !== c.version && approval.state !== 'CHANGES_REQUESTED' ? 'STALE' : approval.state;
  const study = (req.data.STUDIES[c.tenant_id] ?? []).find((s) => s.study_id === c.study_id);
  return {
    id: c.id, study_id: c.study_id, study_title: study?.study_title ?? 'Unknown study', version: c.version,
    prompt_preview: [...c.current_prompt].slice(0, 80).join(''), caption_preview: c.caption ? [...c.caption].slice(0, 80).join('') : null, updated_at: c.updated_at, created_at: c.created_at, created_by: c.created_by,
    validation, review, has_image: !!c.asset_id,
  };
}

/* ---------- Plumbing ---------- */

const LATENCY_MS = 150;

export const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

export const problem = (status: number, code: string, message: string, retryable = false, details?: unknown): Response =>
  json(status, { code, message, request_id: `sim-${crypto.randomUUID().slice(0, 8)}`, retryable, details });

function match(method: string, path: string): { handler: Handler; params: Record<string, string> } | null {
  const parts = path.split('/').filter(Boolean);
  // A fixed segment beats a :param, so /assets/upload-limits is not read as /assets/:id.
  let best: { handler: Handler; params: Record<string, string>; fixed: number } | null = null;
  for (const [key, handler] of Object.entries(ROUTES)) {
    const [m, pattern] = key.split(' ');
    if (m !== method) continue;
    const segs = pattern.split('/').filter(Boolean);
    if (segs.length !== parts.length) continue;
    const params: Record<string, string> = {};
    if (segs.every((s, i) => (s.startsWith(':') ? ((params[s.slice(1)] = decodeURIComponent(parts[i])), true) : s === parts[i]))) {
      const fixed = segs.filter((s) => !s.startsWith(':')).length;
      if (!best || fixed > best.fixed) best = { handler, params, fixed };
    }
  }
  return best && { handler: best.handler, params: best.params };
}

export const mockFetch: typeof fetch = async (input, init) => {
  await new Promise((r) => setTimeout(r, LATENCY_MS));
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, window.location.origin);
  const path = url.pathname.slice(url.pathname.indexOf(API_PREFIX) + API_PREFIX.length) || '/';
  const method = (init?.method ?? 'GET').toUpperCase();
  const headers = new Headers(init?.headers);

  // A file sent to simulation storage: like a signed address, it needs no token. The file is kept in this tab only.
  if (method === 'PUT' && path.startsWith(SIM_STORAGE)) {
    const id = decodeURIComponent(path.slice(SIM_STORAGE.length));
    simStored.add(id);
    if (init?.body instanceof Blob) simFiles.set(id, URL.createObjectURL(init.body));
    return new Response(null, { status: 200 });
  }

  const token = headers.get('Authorization')?.replace(/^Bearer /, '') ?? '';
  const data = await loadMockData();
  // Full addresses: the page draws only full links, never a relative path.
  sampleFiles = Object.fromEntries(Object.entries(data?.SAMPLE_FILES ?? {}).map(([id, path]) => [id, new URL(path, window.location.origin).href]));
  if (!data) return problem(503, 'MOCK_DATA_MISSING', `Simulation needs local dummy data in ${MOCK_DATA_PATH}.`);
  const user = data.USERS.find((u) => u.id === mockServer.userFor(token));
  if (!user) return problem(401, 'UNAUTHENTICATED', 'Sign in again.');

  const route = match(method, path);
  // Like the real API for endpoints in the spec that are not built yet.
  if (!route) return problem(501, 'NOT_IMPLEMENTED', `${method} ${path} is not available yet.`);

  return route.handler({
    data,
    user,
    tenantId: headers.get(TENANT_HEADER),
    ifMatch: headers.get('If-Match'),
    idempotencyKey: headers.get('Idempotency-Key'),
    params: route.params,
    query: url.searchParams,
    body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
  });
};
