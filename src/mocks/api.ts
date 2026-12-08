import { API_PREFIX } from '@/config/env';
import { TENANT_HEADER } from '@/api/http';
import type { Capability, ContextWire, MeWire, StudySnapshot } from '@/api/session';
import { CAPTION_MAX, PROMPT_MAX, type Creative } from '@/api/creatives';
import type { DummyUser, MockTextKind, MockAiFix, MockAsset, MockClientCheck, MockClientMedia, MockClientPost, MockCreative, MockData, MockJob, MockStudy, MockMediaUpload, MockPolicyBundle, MockPolicySource, MockTextSet, MockValidationRun, MockWorkspace } from './types';
import type { AiFix, ClientCheck } from '@/api/clientPosts';
import { fromMicros, sumMoney, toMicros } from '@/api/usage';
import type { Schemas } from '@/api/schemas.gen';
import type { ValidationContext, ValidationRun as ValidationRunRead } from '@/api/validations';
import { evaluate } from './validator';
import { loadMockData, MOCK_DATA_PATH } from './load';
import { mockServer, saveWorkspaces, workspaceFor } from './server';
import { APPROVAL_SORTS, DRAFT_SORTS, PUBLICATION_SORTS, type ActivityQuery, type PublicationQuery, type PublicationSort, type PublicationView, type ApprovalCheck, type ApprovalQuery, type ApprovalSort, type DraftQuery, type DraftSummary, type Member, type Publication, type PublicationRequest } from '@/api/workspace';
import { listQueryProblem, searchList, within } from './listSearch';
import { searchDraftRows } from './draftSearch';
import { ADS_ROUTES } from './ads';
import { META_ROUTES, channelAccountsOf } from './metaAccounts';
import { META_ADS_ROUTES } from './metaAdAccounts';
import type { ApprovalManifestRead, ApprovalRead, ChannelAccountRead } from '@/api/approvals';
import type { PublicationRead } from '@/api/publications';
import { zonedToUtc } from './publishing';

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
// Visibly fake: the real API sends a UUID, and the client checks for one (NRC-20).
const SIM_POLICY_BUNDLE_ID = '00000000-0000-4000-8000-00000000b001';
// NRC-20 "Policy setup required": tenants listed in NO_ACTIVE_POLICY_TENANTS have none.
const hasActivePolicy = (data: MockData, tenantId: string | null | undefined): boolean =>
  !!tenantId && !(data.NO_ACTIVE_POLICY_TENANTS ?? []).includes(tenantId);

const ROUTES: Record<string, Handler> = {
  /* Meta ads (NRC-55, proposed contract in api/ads.ts): see mocks/ads.ts. */
  ...ADS_ROUTES,
  /* Connected Facebook Pages and Instagram accounts and the Meta connect flow (NRC-13): see mocks/metaAccounts.ts. */
  ...META_ROUTES,
  /* The ads login and the ad account of a social set (NRC-51, API PR #55): see mocks/metaAdAccounts.ts. */
  ...META_ADS_ROUTES,
  'GET /me': ({ data, user }) => {
    const me: MeWire = {
      sub: user.user_id,
      username: user.id,
      memberships: Object.values(data.TENANTS)
        .filter((t) => user.grants[t.tenant_id])
        .map((t) => ({ tenant_id: t.tenant_id, tenant_name: t.name, ...user.grants[t.tenant_id] })),
    };
    return json(200, me);
  },

  'GET /context': ({ data, user, tenantId }) => {
    const tenant = Object.values(data.TENANTS).find((t) => t.tenant_id === tenantId);
    const grant = tenantId ? user.grants[tenantId] : undefined;
    if (!tenant || !grant) return problem(403, 'FORBIDDEN', 'This account cannot work in that organisation.');
    const ctx: ContextWire = {
      tenant_id: tenant.tenant_id, tenant_name: tenant.name, roles: grant.roles, capabilities: grant.capabilities,
      studies: (data.STUDIES[tenant.tenant_id] ?? []).map(studyWire),
      languages: data.LANGUAGES,
      post_formats: data.POST_FORMATS.map((f) => ({ ...f, link_fields: f.link_fields ?? [] })),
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
    return c ? versioned(req, 200, c) : problem(404, 'NOT_FOUND', 'This draft does not exist or is not available to you.');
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
    if (body.input_kind !== 'brief' && body.input_kind !== 'text' && body.input_kind !== 'image') {
      return fieldsProblem([{ loc: ['body', 'input_kind'], msg: "Input should be 'brief', 'text' or 'image'", type: 'enum' }]);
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
    if (read.state !== 'SUCCEEDED' || read.input_kind === 'image') {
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
    const e = eligibilityOf(req, c, body.creative_version);
    if (!e.eligible) return problem(409, 'GENERATION_NOT_ELIGIBLE', e.message, false, { reason: e.reason });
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
    // The finished picture becomes the draft's image.
    const c = store(req).get(job.creative_id);
    if (read.state === 'SUCCEEDED' && c && c.asset_id !== job.asset.asset_id && c.version === job.creative_version) {
      c.asset_id = job.asset.asset_id;
      mockServer.saveCreatives();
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
    // As the API: the finished generated images of this tenant's drafts, newest
    // first, a page at a time (cursor = created_at of the last item seen).
    const creatives = [...store(req).values()].filter((c) => c.tenant_id === req.tenantId);
    const finished = [
      ...req.data.ASSETS.filter((a) => a.tenant_id === req.tenantId).map((a) => ({ a, version: creatives.find((c) => c.asset_id === a.asset_id)?.version })),
      ...[...mockServer.jobs().values()].filter((j) => j.tenant_id === req.tenantId && jobMadeImage(j)).map((j) => ({ a: j.asset, version: j.creative_version })),
    ];
    const generated = finished.flatMap(({ a, version }) => {
      const c = creatives.find((x) => x.id === a.creative_id);
      if (!c || version == null) return [];
      const { download_url, download_url_expires_at } = assetRead(a);
      return [{
        asset_id: a.asset_id, creative_id: a.creative_id, creative_version: version, origin: a.origin, mime_type: a.mime_type,
        width_px: a.width_px, height_px: a.height_px, size_bytes: a.size_bytes, created_at: a.created_at,
        created_by: c.created_by, created_by_name: displayName(req, c.created_by), download_url, download_url_expires_at,
      }];
    });
    const uploaded = readyUploads(req).map((u) => {
      const a = uploadAsset(req, u);
      return {
        asset_id: a.asset_id, creative_id: null, creative_version: null, origin: a.origin, study_id: a.study_id, name: a.name, authorization: a.authorization,
        mime_type: a.mime_type, width_px: a.width_px, height_px: a.height_px, size_bytes: a.size_bytes, created_at: a.created_at,
        created_by: u.created_by, created_by_name: displayName(req, u.created_by),
        download_url: placeholderImage(a.width_px, a.height_px, u.name, 'Simulation upload'), download_url_expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
      };
    });
    const items = [...generated, ...uploaded].filter((m) => !archivedAssets.has(`${req.tenantId}:${m.asset_id}`))
      .sort((x, y) => y.created_at.localeCompare(x.created_at));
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
    if (!SIM_UPLOAD_LIMITS.image_types.includes(body.mime_type ?? '')) {
      return problem(422, 'UPLOAD_NOT_ACCEPTED', 'This file type is not accepted.', false, { field: 'mime_type', accepted: SIM_UPLOAD_LIMITS.image_types });
    }
    if ((body.size_bytes ?? 0) > SIM_UPLOAD_LIMITS.image_max_bytes) {
      return problem(422, 'UPLOAD_NOT_ACCEPTED', 'This file is larger than the upload limit.', false, { field: 'size_bytes', max_bytes: SIM_UPLOAD_LIMITS.image_max_bytes });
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
    const q = body as ApprovalQuery;
    const checkOf = (a: MockWorkspace['approvals'][number]): ApprovalCheck => (a.validation.is_current ? a.validation.outcome : 'STALE');
    const rows = ws(req).approvals.map((a) => ({ ...a, is_own: a.submitted_by === req.user.user_id }));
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

  'GET /approvals/:id': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    syncReviewQueue(req);
    const a = ws(req).approvals.find((x) => x.approval_id === req.params.id);
    return a ? json(200, { ...a, is_own: a.submitted_by === req.user.user_id }) : problem(404, 'NOT_FOUND', 'This review request does not exist or is not available to you.');
  },

  'POST /approvals/:id/decision': (req) => {
    const denied = needCap(req, 'approval:decide');
    if (denied) return denied;
    syncReviewQueue(req);
    const a = ws(req).approvals.find((x) => x.approval_id === req.params.id);
    if (!a) return problem(404, 'NOT_FOUND', 'This review request does not exist or is not available to you.');
    const b = req.body as { decision?: string; reason?: string; creative_version?: number };
    if (a.submitted_by === req.user.user_id) return problem(403, 'SELF_APPROVAL', 'You cannot decide on your own submission.');
    if (a.state !== 'PENDING') return problem(409, 'NOT_PENDING', 'This request was already decided or is out of date.');
    if (b.creative_version !== a.creative_version) return problem(409, 'VERSION_CONFLICT', 'The draft changed. Reload before deciding.', false, { current_version: a.creative_version });
    if (!a.validation.is_current || a.validation.outcome === 'FAIL') return problem(409, 'NOT_ELIGIBLE', 'Validation for this version did not pass. It cannot be approved.');
    if (!['APPROVE', 'REQUEST_CHANGES', 'REJECT'].includes(b.decision ?? '')) return fieldsProblem([{ loc: ['body', 'decision'], msg: 'Choose a decision.', type: 'missing' }]);
    if (b.decision !== 'APPROVE' && !b.reason?.trim()) return fieldsProblem([{ loc: ['body', 'reason'], msg: 'Say what needs to change.', type: 'missing' }]);
    a.state = b.decision === 'APPROVE' ? 'APPROVED' : b.decision === 'REJECT' ? 'REJECTED' : 'CHANGES_REQUESTED';
    a.decided_by = req.user.user_id;
    a.decided_at = new Date().toISOString();
    a.reason = b.reason?.trim() || null;
    logActivity(req, a.state === 'APPROVED' ? 'approved' : a.state === 'REJECTED' ? 'rejected' : 'requested changes on', `${a.creative_id} v${a.creative_version}`, `/marketing/approvals/${a.approval_id}`);
    return json(200, { ...a, is_own: false });
  },

  /* ---------- Post review (NRC-12): the manifest, the decision and its history, for one post ---------- */

  'GET /creatives/:id/approval-manifest': (req) => {
    const denied = needCap(req, 'approval:decide');
    if (denied) return denied;
    const c = find(req);
    if (!c) return problem(404, 'NOT_FOUND', 'This draft does not exist or is not available to you.');
    const asked = req.query.get('version');
    const read = reviewManifest(req, c, req.query.get('channel_account_id') || null, asked ? Number(asked) : undefined);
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

  'POST /approvals': (req) => {
    const denied = needCap(req, 'approval:decide');
    if (denied) return denied;
    const key = req.idempotencyKey;
    if (!key || !/^[A-Za-z0-9_-]{8,128}$/.test(key)) {
      return fieldsProblem([{ loc: ['header', 'Idempotency-Key'], msg: 'Send an Idempotency-Key of 8 to 128 letters, digits, _ or -.', type: 'missing' }]);
    }
    const b = (req.body ?? {}) as Partial<Schemas['ApprovalCreate']>;
    const c = b.creative_id ? store(req).get(b.creative_id) : undefined;
    if (c?.tenant_id !== req.tenantId) return problem(404, 'NOT_FOUND', 'This draft does not exist or is not available to you.');
    const earlier = reviewDecisions(req, c).find((d) => d.key === key);
    if (earlier) {
      return earlier.payload === JSON.stringify(b)
        ? json(201, reviewRead(req, c, earlier.approval))
        : problem(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used for a different request.');
    }
    if (!['APPROVE', 'REJECT', 'REQUEST_CHANGES'].includes(b.decision ?? '')) return fieldsProblem([{ loc: ['body', 'decision'], msg: 'Choose a decision.', type: 'missing' }]);
    if (reviewAuthors(c).includes(req.user.user_id)) return problem(403, 'SELF_APPROVAL_NOT_ALLOWED', 'You wrote or generated part of this content, so you cannot approve it.');
    const m = reviewManifest(req, c, b.channel_account_id ?? null);
    if (m instanceof Response) return m;
    if (b.creative_version !== c.version || b.manifest_sha256 !== m.manifest_sha256) {
      return problem(409, 'APPROVAL_MANIFEST_MISMATCH', 'The creative changed since you loaded it. Reload and review it again.', false, { manifest_sha256: m.manifest_sha256, current_version: c.version });
    }
    if (b.expected_sequence !== m.latest_sequence) {
      return problem(409, 'DECISION_CONFLICT', 'Someone else decided on this creative first. Reload the history.', false, { current_sequence: m.latest_sequence });
    }
    if (b.decision !== 'APPROVE' && !b.reason?.trim()) return fieldsProblem([{ loc: ['body', 'reason'], msg: 'Say what needs to change.', type: 'missing' }]);
    if (b.decision === 'APPROVE') {
      const given = b.adjudications ?? [];
      const missing = m.adjudications_required.filter((a) => !given.some((g) => g.validation_run_id === a.validation_run_id && g.rule_id === a.rule_id && g.reason?.trim()));
      if (m.blockers.length || missing.length) {
        return problem(409, 'APPROVAL_NOT_ALLOWED', 'This creative version cannot be approved yet.', false, { blockers: m.blockers, missing_adjudications: missing, invalid_adjudications: [] });
      }
    }
    const sim = req.data.REVIEW_SIM;
    if (!sim) return problem(503, 'MOCK_DATA_MISSING', 'Simulation needs REVIEW_SIM in src/mocks/data.ts.');
    const now = Date.now();
    const approval: ApprovalRead = {
      approval_id: `sim-approval-${crypto.randomUUID().slice(0, 8)}`, creative_id: c.id, creative_version: c.version, sequence: m.latest_sequence + 1,
      decision: b.decision!, manifest_sha256: m.manifest_sha256, manifest: m.manifest,
      approver_sub: req.user.user_id, approver_name: displayName(req, req.user.user_id), approver_roles: req.user.grants[req.tenantId ?? '']?.roles ?? [],
      reason: b.reason?.trim() || null,
      adjudications: (b.adjudications ?? []).map((g) => {
        const need = m.adjudications_required.find((a) => a.validation_run_id === g.validation_run_id && a.rule_id === g.rule_id);
        return { validation_run_id: g.validation_run_id, input_kind: need?.input_kind ?? 'brief', rule_id: g.rule_id, rule_version: need?.rule_version ?? 1, result: need?.result ?? 'NEEDS_REVIEW', reason: g.reason, evidence: g.evidence ?? null };
      }),
      permission_policy: { policy: 'approval-permissions-v1', capability: 'approval:decide', approver_roles: ['reviewer'], separation_required: true, validity_days: sim.validity_hours / 24 },
      expires_at: new Date(now + sim.validity_hours * 3600_000).toISOString(), created_at: new Date(now).toISOString(),
      fresh: null, stale_reasons: [], invalidations: [],
    };
    const list = reviewDecisions(req, c);
    list.push({ key, payload: JSON.stringify(b), approval });
    mockServer.decisions.set(`${req.tenantId}:${c.id}`, list);
    return json(201, reviewRead(req, c, approval));
  },

  /* ---------- Publishing (NRC-14, NRC-49): publications and the tenant's pause ---------- */

  'GET /publications/:id': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const rec = publicationRecord(req, req.params.id);
    return rec ? json(200, settlePublication(req, rec)) : problem(404, 'NOT_FOUND', 'Publication not found or not visible to you.');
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
    const refused = approvalRefusal(req, p.creative_id, p.approval_id);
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
    return denied ?? json(200, ws(req).accounts);
  },

  'GET /social-sets': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    // The count is what the set holds now, so it moves when accounts are connected or removed.
    const sets = (ws(req).social_sets ?? []).map((s) => ({ ...s, account_count: ws(req).accounts.filter((a) => a.social_set_id === s.social_set_id).length }));
    // The real contract (SocialSetPage, API main) always asks for a page size; the older proposed screens read a plain list.
    if (req.query.has('limit')) {
      const limit = Math.max(1, Math.min(100, Number(req.query.get('limit')) || 50));
      const fake = new Date(0).toISOString();
      const items = sets.slice(0, limit).map((s) => ({
        id: s.social_set_id, name: s.name, description: s.region, account_count: s.account_count, permission: null, created_by: 'sim-admin', created_at: fake, updated_at: fake,
      }));
      return json(200, { items, next_cursor: sets.length > limit ? `sim-set-cursor-${limit}` : null });
    }
    return json(200, sets);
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
    if (pub.state !== 'SCHEDULED' && pub.state !== 'QUEUED') return problem(409, 'NOT_CANCELLABLE', 'Only a post that has not been sent can be cancelled.');
    pub.state = 'CANCELLED';
    pub.state_reason = 'Cancelled before sending.';
    pub.channels.forEach((c) => { c.state = 'CANCELLED'; });
    logActivity(req, 'cancelled', pub.publication_id, '/marketing/publications/planner');
    return json(200, pub);
  },

  'POST /publications/:id/reschedule': (req) => {
    const real = publicationRecord(req, req.params.id);
    if (real) return publicationReschedule(req, real);
    const denied = needCap(req, 'publication:manage');
    if (denied) return denied;
    const pub = ws(req).publications.find((p) => p.publication_id === req.params.id);
    if (!pub) return problem(404, 'NOT_FOUND', 'This publication does not exist.');
    if (pub.state !== 'SCHEDULED') return problem(409, 'NOT_RESCHEDULABLE', 'Only a scheduled post that has not been sent can be moved.');
    const b = req.body as { publish_at?: string; timezone?: string };
    if (!b.publish_at) return fieldsProblem([{ loc: ['body', 'publish_at'], msg: 'Choose a date and time.', type: 'missing' }]);
    if (Date.parse(b.publish_at) < Date.now() - 60_000) return fieldsProblem([{ loc: ['body', 'publish_at'], msg: 'Choose a time in the future.', type: 'value_error' }]);
    pub.publish_at = b.publish_at;
    pub.timezone = b.timezone ?? pub.timezone;
    logActivity(req, 'rescheduled', pub.publication_id, '/marketing/publications/planner');
    saveWorkspaces();
    return json(200, pub);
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

  /* ---------- Client posts: validation only (NRC-41, proposed contract) ---------- */

  'POST /client-uploads': (req) => {
    const denied = needCap(req, 'creative:write');
    if (denied) return denied;
    const b = req.body as { file_name?: string; mime_type?: string; size_bytes?: number };
    if (!b.file_name?.trim()) return fieldsProblem([{ loc: ['body', 'file_name'], msg: 'Choose a file to upload.', type: 'missing' }]);
    const kind = b.mime_type?.startsWith('video/') ? 'video' as const : b.mime_type?.startsWith('image/') ? 'image' as const : null;
    // As the server would after inspecting the bytes: wrong type, too large or unreadable files are rejected with a reason.
    const reason = !kind ? 'Only images and videos can be checked.'
      : (b.size_bytes ?? 0) > MAX_UPLOAD_BYTES ? 'The file is larger than 200 MB.'
        : /corrupt/i.test(b.file_name) ? 'The file could not be read. It may be damaged; export it again and upload the new file.'
          : null;
    const media: MockClientMedia = {
      tenant_id: req.tenantId ?? '', asset_id: `sim-upload-${crypto.randomUUID().slice(0, 8)}`,
      kind: kind ?? 'image', file_name: b.file_name, mime_type: b.mime_type ?? 'application/octet-stream', size_bytes: b.size_bytes ?? 0,
      width_px: kind === 'video' ? 1080 : 1080, height_px: kind === 'video' ? 1920 : 1080, duration_s: kind === 'video' ? 15 : null,
      state: reason ? 'REJECTED' : 'READY', state_reason: reason,
    };
    mockServer.client().media.set(media.asset_id, media);
    mockServer.saveClient();
    return json(201, clientMediaRead(media));
  },

  'POST /client-posts': (req) => {
    const denied = needCap(req, 'creative:write');
    if (denied) return denied;
    const key = req.idempotencyKey;
    if (!key) return fieldsProblem([{ loc: ['header', 'Idempotency-Key'], msg: 'Send an Idempotency-Key.', type: 'missing' }]);
    const b = req.body as { study_id?: string; language?: string; channel?: string; post_format?: string; caption?: string | null; asset_ids?: string[] };
    const payload = JSON.stringify(b);
    const earlier = mockServer.idempotency.get(`${req.tenantId}:client:${key}`);
    if (earlier) {
      if (earlier.payload !== payload) return problem(409, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used with a different request.');
      return clientPostRead(req, 200, mockServer.client().posts.get(earlier.id)!);
    }
    const study = (req.data.STUDIES[req.tenantId ?? ''] ?? []).find((s) => s.study_id === b.study_id);
    const errs = [...checkSetup(req.data, b), ...clientContentErrors(req, b.caption ?? null, b.asset_ids ?? [])];
    if (!study) errs.push({ loc: ['body', 'study_id'], msg: 'Choose a study.', type: 'missing' });
    else if (study.recruitment_status !== 'recruiting') errs.push({ loc: ['body', 'study_id'], msg: 'This study is closed to recruitment.', type: 'value_error' });
    if (errs.length) return fieldsProblem(errs);
    const now = new Date().toISOString();
    const post: MockClientPost = {
      tenant_id: req.tenantId ?? '', id: `sim-cp-${crypto.randomUUID().slice(0, 8)}`, version: 1,
      study_id: b.study_id!, language: b.language as MockClientPost['language'], channel: b.channel as MockClientPost['channel'],
      post_format: b.post_format as MockClientPost['post_format'], origin: 'CLIENT_UPLOAD', workflow_mode: 'VALIDATION_ONLY',
      caption: b.caption?.trim() ? b.caption : null, asset_ids: b.asset_ids ?? [], created_by: req.user.user_id,
      created_at: now, updated_at: now, change_note: 'Uploaded', history: [], generation_requests: 0,
    };
    mockServer.client().posts.set(post.id, post);
    mockServer.saveClient();
    mockServer.idempotency.set(`${req.tenantId}:client:${key}`, { payload, id: post.id });
    return clientPostRead(req, 201, post);
  },

  'GET /client-posts/:id': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const post = findClientPost(req);
    return post ? clientPostRead(req, 200, post) : problem(404, 'NOT_FOUND', 'This post does not exist or is not available to you.');
  },

  'PATCH /client-posts/:id': (req) => {
    const denied = needCap(req, 'creative:write');
    if (denied) return denied;
    const post = findClientPost(req);
    if (!post) return problem(404, 'NOT_FOUND', 'This post does not exist or is not available to you.');
    if (!req.ifMatch) return problem(428, 'PRECONDITION_REQUIRED', 'Send If-Match with the version you edited.');
    if (req.ifMatch !== `"${post.version}"`) {
      return problem(412, 'VERSION_CONFLICT', 'The post changed since you loaded it. Reload it and try again.', false, { current_version: post.version });
    }
    const b = req.body as { caption?: string | null; asset_ids?: string[]; change_note?: string };
    const caption = b.caption === undefined ? post.caption : b.caption?.trim() ? b.caption : null;
    const assetIds = b.asset_ids ?? post.asset_ids;
    const errs = clientContentErrors(req, caption, assetIds);
    if (errs.length) return fieldsProblem(errs);
    post.history.push({
      version: post.version, caption: post.caption, asset_ids: post.asset_ids, change_note: post.change_note,
      created_by: post.updated_by ?? post.created_by, created_at: post.updated_at,
    });
    post.caption = caption;
    post.asset_ids = assetIds;
    post.version += 1;
    post.change_note = b.change_note?.trim() || 'Edited';
    post.updated_at = new Date().toISOString();
    post.updated_by = req.user.user_id;
    mockServer.saveClient();
    return clientPostRead(req, 200, post);
  },

  'POST /client-posts/:id/checks': (req) => {
    const denied = needCap(req, 'validation:run');
    if (denied) return denied;
    const post = findClientPost(req);
    if (!post) return problem(404, 'NOT_FOUND', 'This post does not exist or is not available to you.');
    const key = req.idempotencyKey;
    if (!key) return fieldsProblem([{ loc: ['header', 'Idempotency-Key'], msg: 'Send an Idempotency-Key.', type: 'missing' }]);
    const b = req.body as { post_version?: number };
    const payload = JSON.stringify({ id: post.id, ...b });
    const earlier = mockServer.idempotency.get(`${req.tenantId}:client-check:${key}`);
    if (earlier) {
      if (earlier.payload !== payload) return problem(409, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used with a different request.');
      return json(202, { check_id: earlier.id, state: 'QUEUED' });
    }
    if (b.post_version !== post.version) {
      return problem(409, 'VERSION_CONFLICT', 'The post changed since you loaded it. Reload it and check the latest version.', false, { current_version: post.version });
    }
    const check = clientCheckOf(req, post);
    mockServer.client().checks.set(check.final.check_id, check);
    mockServer.saveClient();
    mockServer.idempotency.set(`${req.tenantId}:client-check:${key}`, { payload, id: check.final.check_id });
    return json(202, { check_id: check.final.check_id, state: 'QUEUED' });
  },

  'GET /client-posts/:id/checks/latest': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const post = findClientPost(req);
    if (!post) return problem(404, 'NOT_FOUND', 'This post does not exist or is not available to you.');
    const latest = [...mockServer.client().checks.values()]
      .filter((c) => c.post_id === post.id && c.tenant_id === req.tenantId)
      .sort((a, b) => b.started_ms - a.started_ms)[0];
    return latest ? json(200, readClientCheck(latest, post)) : problem(404, 'NOT_FOUND', 'This post has not been checked yet.');
  },

  'GET /client-posts/:id/versions': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const post = findClientPost(req);
    if (!post) return problem(404, 'NOT_FOUND', 'This post does not exist or is not available to you.');
    const files = mockServer.client().media;
    const checks = [...mockServer.client().checks.values()]
      .filter((c) => c.post_id === post.id && c.tenant_id === req.tenantId)
      .sort((a, b) => b.started_ms - a.started_ms);
    const all = [
      { version: post.version, caption: post.caption, asset_ids: post.asset_ids, change_note: post.change_note, created_by: post.updated_by ?? post.created_by, created_at: post.updated_at },
      ...[...post.history].reverse(),
    ];
    const items = all.map((v) => {
      const c = checks.find((x) => x.final.post_version === v.version);
      const read = c ? readClientCheck(c, post) : null;
      const createdBy = v.created_by ?? post.created_by;
      return {
        version: v.version, caption: v.caption, change_note: v.change_note,
        media: v.asset_ids.flatMap((assetId) => { const m = files.get(assetId); return m?.tenant_id === req.tenantId ? [clientMediaRead(m)] : []; }),
        created_by: createdBy, created_by_name: displayName(req, createdBy), created_at: v.created_at ?? post.created_at,
        check: read && {
          check_id: read.check_id, state: read.state, outcome: read.outcome, evaluated_at: read.evaluated_at,
          has_coverage_gaps: read.parts.some((p) => p.coverage_gaps.length > 0),
        },
      };
    });
    return json(200, { items });
  },

  'POST /client-posts/:id/ai-fixes': (req) => {
    const denied = needCap(req, 'generation:run');
    if (denied) return denied;
    const post = findClientPost(req);
    if (!post) return problem(404, 'NOT_FOUND', 'This post does not exist or is not available to you.');
    const key = req.idempotencyKey;
    if (!key) return fieldsProblem([{ loc: ['header', 'Idempotency-Key'], msg: 'Send an Idempotency-Key.', type: 'missing' }]);
    const b = req.body as { post_version?: number; asset_id?: string; instructions?: string | null };
    const payload = JSON.stringify({ id: post.id, ...b });
    const earlier = mockServer.idempotency.get(`${req.tenantId}:ai-fix:${key}`);
    if (earlier) {
      if (earlier.payload !== payload) return problem(409, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used with a different request.');
      return json(202, readAiFix(mockServer.client().fixes.get(earlier.id)!));
    }
    if (b.instructions && codePoints(b.instructions) > 500) {
      return fieldsProblem([{ loc: ['body', 'instructions'], msg: 'Shorten the instructions to 500 characters.', type: 'string_too_long' }]);
    }
    if (b.post_version !== post.version) {
      return problem(409, 'VERSION_CONFLICT', 'The post changed since you loaded it. Reload it and try again.', false, { current_version: post.version });
    }
    // Only an image the current, finished check flagged can be fixed.
    const latest = [...mockServer.client().checks.values()]
      .filter((c) => c.post_id === post.id && c.tenant_id === req.tenantId)
      .sort((x, y) => y.started_ms - x.started_ms)[0];
    const read = latest ? readClientCheck(latest, post) : null;
    const part = read?.is_current && read.state === 'SUCCEEDED' ? read.parts.find((p) => p.asset_id === b.asset_id) : undefined;
    if (part?.target !== 'image' || !part.findings.length) {
      return problem(409, 'AI_FIX_NOT_ELIGIBLE', 'Only an image flagged by the check of the current version can be fixed with AI.');
    }
    const source = mockServer.client().media.get(b.asset_id ?? '')!;
    const suffix = crypto.randomUUID().slice(0, 8);
    const fix: MockAiFix = {
      tenant_id: post.tenant_id, fix_id: `sim-fix-${suffix}`, post_id: post.id, post_version: post.version, asset_id: source.asset_id,
      instructions: b.instructions?.trim() || null, started_ms: Date.now(), created_by: req.user.user_id,
      // No flagged words in the name: the fake checker reads the name as the text on the image.
      result: {
        tenant_id: post.tenant_id, asset_id: `sim-upload-${suffix}`, kind: 'image', file_name: `ai-fixed-image-${suffix}.png`, mime_type: 'image/png',
        size_bytes: 600, width_px: source.width_px, height_px: source.height_px, duration_s: null, state: 'READY', state_reason: null, origin: 'ai_fix',
      },
    };
    mockServer.client().fixes.set(fix.fix_id, fix);
    mockServer.client().media.set(fix.result.asset_id, fix.result);
    post.generation_requests = (post.generation_requests ?? 0) + 1;
    mockServer.saveClient();
    mockServer.idempotency.set(`${req.tenantId}:ai-fix:${key}`, { payload, id: fix.fix_id });
    return json(202, readAiFix(fix));
  },

  'GET /client-posts/:id/ai-fixes/:fixId': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const fix = mockServer.client().fixes.get(req.params.fixId);
    if (fix?.tenant_id !== req.tenantId || fix.post_id !== req.params.id) return problem(404, 'NOT_FOUND', 'This AI fix does not exist or is not available to you.');
    return json(200, readAiFix(fix));
  },

  /* ---------- Generation usage and balance (NRC-44, proposed contract) ---------- */

  'GET /usage/balance': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const u = req.data.USAGE?.[req.tenantId ?? ''];
    return json(200, u?.balance ?? {
      provider: 'Higgsfield (simulation)', currency: 'USD', source: 'UNAVAILABLE', amount: null, as_of: null,
      reserved: '0.00', allocation: null, low_threshold: '5.00', recharge_url: null, provider_tokens: null,
    });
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
    const items = all.slice(offset, offset + USAGE_PAGE);
    const sum = (pick: (a: (typeof all)[number]) => string | null) => sumMoney(all.map(pick).filter((v): v is string => v != null));
    return json(200, {
      items,
      next_cursor: offset + USAGE_PAGE < all.length ? String(offset + USAGE_PAGE) : null,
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

  /* ---------- Dashboards (NRC-46, proposed contract in api/analytics.ts) ---------- */

  'GET /analytics/dashboard': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const q = req.query;
    const from = q.get('from'); const to = q.get('to'); const workflow = q.get('workflow'); const setId = q.get('social_set_id');
    const inRange = (iso: string | null) => !!iso && (!from || iso >= `${from}T00:00`) && (!to || iso <= `${to}T23:59:59Z`);

    // Usage: the same attempts the usage page lists, so the two always agree.
    const attempts = (req.data.USAGE?.[req.tenantId ?? '']?.attempts ?? [])
      .filter((a) => inRange(a.created_at) && (!workflow || a.workflow === workflow));
    const usable = attempts.filter((a) => a.outcome === 'USED');
    const confirmed = sumMoney(attempts.map((a) => a.confirmed).filter((v): v is string => v != null));
    const publications = ws(req).publications.filter((p) => inRange(p.publish_at ?? p.created_at));
    const publishedPosts = new Set(publications.filter((p) => p.channels.some((c) => c.state === 'PUBLISHED')).map((p) => p.creative_id)).size;
    const per = (n: number) => (n ? fromMicros(toMicros(confirmed) / BigInt(n)) : null);
    const models = [...new Set(attempts.map((a) => a.model_label))].map((label) => {
      const rows = attempts.filter((a) => a.model_label === label);
      return { model_label: label, attempts: rows.length, usable: rows.filter((a) => a.outcome === 'USED').length, confirmed: sumMoney(rows.map((a) => a.confirmed ?? '0')) };
    });

    // Validation: every finished run in this organisation.
    const runs = [...mockServer.runs(req.data.VALIDATION_RUNS).values()]
      .filter((r) => r.tenant_id === req.tenantId && r.final.state === 'SUCCEEDED' && (!r.final.evaluated_at || inRange(r.final.evaluated_at)));
    const counts = new Map<string, number>();
    for (const r of runs) for (const f of r.final.findings) counts.set(f.rule_id, (counts.get(f.rule_id) ?? 0) + 1);
    const rule = (id: string) => req.data.VALIDATION_RULES.find((x) => x.rule_id === id);

    // Social: per account only; a figure the network does not report stays null.
    const accounts = ws(req).accounts.filter((a) => !setId || a.social_set_id === setId);
    const channelState = (s: string) => publications.flatMap((p) => p.channels).filter((c) => accounts.some((a) => a.account_id === c.account_id) && c.state === s).length;

    return json(200, {
      generated_at: new Date().toISOString(),
      usage: {
        freshness: { as_of: req.data.USAGE?.[req.tenantId ?? ''] ? new Date(Date.now() - 10 * 60_000).toISOString() : null, partial: attempts.some((a) => a.status === 'UNKNOWN') ? 'Some attempts are not billed yet; their estimates are shown apart.' : null },
        attempts: attempts.length, usable_outputs: usable.length, published_posts: publishedPosts,
        confirmed, unconfirmed_estimate: sumMoney(attempts.filter((a) => a.confirmed == null).map((a) => a.estimated)),
        cost_per_usable: per(usable.length), cost_per_published: per(publishedPosts),
        median_latency_s: attempts.length ? 38 : null,
        by_model: models,
      },
      validation: {
        freshness: { as_of: new Date(Date.now() - 2 * 60_000).toISOString(), partial: null },
        runs: runs.length,
        pass: runs.filter((r) => r.final.outcome === 'PASS').length,
        fail: runs.filter((r) => r.final.outcome === 'FAIL').length,
        needs_review: runs.filter((r) => r.final.outcome === 'NEEDS_REVIEW').length,
        unable_to_assess: runs.filter((r) => r.final.rule_results.some((x) => x.mandatory && x.result === 'UNABLE_TO_ASSESS')).length,
        avg_correction_rounds: runs.some((r) => r.final.outcome === 'PASS') ? 2.3 : null,
        top_rules: [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
          .map(([id, n]) => ({ rule_id: id, title: rule(id)?.explanation ?? id, findings: n })),
      },
      social: {
        freshness: { as_of: new Date(Date.now() - 6 * 3600_000).toISOString(), partial: 'Networks update their figures at different times; some accounts report none.' },
        published: channelState('PUBLISHED'), failed: channelState('FAILED'), unknown: channelState('UNKNOWN'), partial: publications.filter((p) => p.state === 'PARTIAL').length, manual: channelState('MANUAL'),
        by_account: accounts.map((a) => {
          const m = req.data.SOCIAL_METRICS?.[a.account_id];
          return {
            account_id: a.account_id, channel: a.channel, account_name: a.name,
            posts: publications.filter((p) => p.channels.some((c) => c.account_id === a.account_id && c.state === 'PUBLISHED')).length,
            impressions: m?.impressions ?? null, engagements: m?.engagements ?? null, video_views: m?.video_views ?? null,
            unavailable_reason: m ? null : a.publish_mode === 'MANUAL' ? 'Posted by hand: no figures come back.' : 'The network has not reported figures for this account.',
          };
        }),
      },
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
  const creative: Creative = { ...rest, ...briefFieldsOf(c), validation_runs: runsFor(req, c).map((r) => summaryOf(readRun(r, c))) };
  return json(status, creative, { ETag: etagOf(c), ...headers });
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
      evaluated_at: null, gates: [], rule_results: [], findings: [], coverage_gaps: [],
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

function makeRun(req: MockRequest, c: MockCreative, inputKind: MockTextKind | 'image', assetId: string | null): MockValidationRun {
  const text = inputKind === 'image' ? '' : textOfKind(c, inputKind);
  const failure = mockServer.nextValidationFailure;
  mockServer.nextValidationFailure = null;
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
    : inputKind === 'image' ? IMAGE_RESULT
      // A few words on an image are never "too short to assess": only the phrase rules apply to them.
      : evaluate(text, inputKind === 'image_text' ? req.data.VALIDATION_RULES.filter((r) => r.check.kind === 'phrases') : req.data.VALIDATION_RULES);
  const run: MockValidationRun = {
    tenant_id: c.tenant_id, creative_id: c.id, started_ms: Date.now(),
    final: {
      validation_run_id: id, job_id: `sim-job-${id.slice(8)}`, input_kind: inputKind,
      creative_version: c.version, state: failure ? 'FAILED' : 'SUCCEEDED', is_current: true,
      evaluated_at: null, input_hash: `sim-${text.length}`, asset_id: inputKind === 'image' ? assetId : null,
      study_snapshot_version: c.study_snapshot_version, policy_bundle_version: req.data.POLICY_BUNDLE_VERSION,
      ...result,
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
    suggestions: {
      state: running ? 'RUNNING' : 'SUCCEEDED',
      result: running ? null : items.length ? 'READY' : 'NOT_NEEDED',
      failure: null, is_simulated: true, model_id: running ? null : 'sim-suggest', prompt_version: running ? null : 'sim-1',
      items: running ? [] : items,
    },
  };
}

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
const studyWire = (s: MockStudy): StudySnapshot => ({
  ...s, study_title_source: s.study_title_source ?? 'source', recruitment_starts_at: s.recruitment_starts_at ?? null, recruitment_ends_at: s.recruitment_ends_at ?? null,
  facts: { ...s.facts, approved_claim_records: s.facts.approved_claim_records ?? [], required_disclosure_records: s.facts.required_disclosure_records ?? [] },
});

/** Files removed from the library in this tab (key tenant:asset), as the API's archive events. */
const archivedAssets = new Map<string, { archived_at: string; archived_by: string; reason: string | null }>();

const isAdmin = (req: MockRequest): boolean => !!req.tenantId && (req.user.grants[req.tenantId]?.roles ?? []).includes('admin');

/** A library file of this tenant and who added it: a generated image or a finished upload. */
function libraryFile(req: MockRequest, assetId: string): { asset_id: string; created_by: string } | null {
  const creatives = [...store(req).values()].filter((c) => c.tenant_id === req.tenantId);
  const made = [...req.data.ASSETS.filter((a) => a.tenant_id === req.tenantId), ...[...mockServer.jobs().values()].filter((j) => j.tenant_id === req.tenantId && jobMadeImage(j)).map((j) => j.asset)]
    .find((a) => a.asset_id === assetId);
  const maker = made && creatives.find((c) => c.id === made.creative_id);
  if (made && maker) return { asset_id: assetId, created_by: maker.created_by };
  const upload = readyUploads(req).find((u) => uploadAsset(req, u).asset_id === assetId);
  return upload ? { asset_id: assetId, created_by: upload.created_by } : null;
}

const versionOf = (c: MockCreative) => ({
  ...briefFieldsOf(c), version: c.version, current_prompt: c.current_prompt, caption: c.caption, image_text: c.image_text ?? null, study_snapshot_id: c.study_snapshot_id,
  language: c.language, channel: c.channel, post_format: c.post_format, created_by: c.created_by, created_by_name: null, created_at: c.updated_at,
  // The newest image of the version (API #69); the simulation keeps no per-version image.
  asset_id: null,
});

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
const SIM_UPLOAD_LIMITS: Schemas['UploadLimits'] = { image_types: ['image/png', 'image/jpeg'], image_max_bytes: 20_971_520, upload_url_ttl_seconds: 600 };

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
      manifest_sha256: m.manifest_sha256, manifest: m.manifest,
      approver_sub: 'sim-reviewer', approver_name: displayName(req, 'sim-reviewer'), approver_roles: ['reviewer'], reason: null, adjudications: [],
      permission_policy: { policy: 'approval-permissions-v1', capability: 'approval:decide', approver_roles: ['reviewer'], separation_required: true, validity_days: sim.validity_hours / 24 },
      expires_at: new Date(at + sim.validity_hours * 3600_000).toISOString(), created_at: new Date(at).toISOString(), fresh: null, stale_reasons: [], invalidations: [],
    },
  });
}

/** Everyone who wrote a version: they cannot approve it. */
const reviewAuthors = (c: MockCreative): string[] => [...new Set([c.created_by, ...(c.history ?? []).map((v) => v.created_by)].filter((x): x is string => !!x))];

/**
 * What a reviewer would approve for one account, with the reasons it cannot be approved yet. A
 * check that failed blocks; a check that needs a person asks for an adjudication of its rules.
 */
function reviewManifest(req: MockRequest, c: MockCreative, accountId: string | null, asked?: number): ReviewManifest | Response {
  const sim = req.data.REVIEW_SIM;
  if (!sim) return problem(503, 'MOCK_DATA_MISSING', 'Simulation needs REVIEW_SIM in src/mocks/data.ts.');
  if (accountId && !reviewAccounts(req).some((a) => a.id === accountId)) return problem(404, 'NOT_FOUND', 'This channel account does not exist or is not available to you.');
  const blockers: ReviewManifest['blockers'] = [];
  const adjudications: ReviewManifest['adjudications_required'] = [];
  const block = (code: ReviewManifest['blockers'][number]['code'], message: string, kind?: 'brief' | 'text' | 'image', run?: string) =>
    blockers.push({ code, message, input_kind: kind ?? null, validation_run_id: run ?? null, rule_id: null });
  if (asked !== undefined && asked !== c.version) block('NOT_CURRENT_VERSION', `Version ${asked} is not the current version. Review version ${c.version}.`);
  const study = (req.data.STUDIES[c.tenant_id] ?? []).find((s) => s.study_id === c.study_id);
  if (study?.recruitment_status !== 'recruiting') block('STUDY_CLOSED', 'The study is closed to recruitment, so this post cannot be approved.');
  if (!accountId) block('PLACEMENT_MISSING', 'Choose the channel account the post goes to. An approval covers that account only.');

  const asset = c.asset_id ? findAsset(req, c.asset_id) : undefined;
  if (!asset) block('IMAGE_MISSING', 'This post has no image yet.', 'image');
  const word = { brief: 'brief', text: 'caption', image: 'image' } as const;
  const validation_runs: ReviewManifest['manifest']['validation_runs'] = [];
  for (const kind of ['brief', 'text', 'image'] as const) {
    if ((kind === 'text' && !c.caption) || (kind === 'image' && !asset)) continue;
    const mine = runsFor(req, c).find((r) => r.final.input_kind === kind && r.final.creative_version === c.version);
    if (!mine) { block(kind === 'image' ? 'IMAGE_NOT_VALIDATED' : 'VALIDATION_MISSING', `The ${word[kind]} of this version has no validation yet. Validate the version first.`, kind); continue; }
    const run = readRun(mine, c);
    validation_runs.push({ input_kind: kind, validation_run_id: run.validation_run_id, outcome: run.outcome, input_hash: run.input_hash, policy_bundle_version: run.policy_bundle_version ?? req.data.POLICY_BUNDLE_VERSION });
    const id = run.validation_run_id;
    if (run.state !== 'SUCCEEDED' || !run.outcome) block('VALIDATION_INCOMPLETE', `The ${word[kind]} check is still running.`, kind, id);
    else if (run.outcome === 'FAIL') block('VALIDATION_FAILED', `The ${word[kind]} failed its validation. The creator must fix it and check the new version.`, kind, id);
    else if (run.outcome === 'NEEDS_REVIEW') {
      const open = run.rule_results.filter((r) => r.result === 'NEEDS_REVIEW' && !r.mandatory);
      if (!open.length) block('VALIDATION_UNRESOLVED', `The ${word[kind]} check needs a person to look at it, and no rule can be adjudicated here.`, kind, id);
      adjudications.push(...open.map((r) => ({ validation_run_id: id, input_kind: kind, rule_id: r.rule_id, rule_version: r.rule_version, mandatory: r.mandatory, result: r.result })));
    }
  }
  const manifest: ReviewManifest['manifest'] = {
    manifest_schema: 'approval-manifest-v1',
    creative: { creative_id: c.id, version: c.version, authors: reviewAuthors(c) },
    content: { prompt: c.current_prompt, caption: c.caption, language: 'en', script: null },
    placement: { channel: 'facebook', post_format: c.post_format === 'story_image' ? 'story_image' : 'feed_image', channel_account_id: accountId, audience: null, site: null, destination_url: null },
    asset: asset ? { asset_id: asset.asset_id, checksum_sha256: asset.checksum_sha256, s3_version_id: null, mime_type: asset.mime_type, size_bytes: asset.size_bytes, width_px: asset.width_px, height_px: asset.height_px } : null,
    study: { study_id: c.study_id, snapshot_id: c.study_snapshot_id ?? study?.snapshot_id ?? 'sim-snapshot', snapshot_version: c.study_snapshot_version ?? study?.version ?? 1 },
    policy: { policy_bundle_id: SIM_POLICY_BUNDLE_ID, version: req.data.POLICY_BUNDLE_VERSION },
    validation_runs,
    media_authorizations: [],
  };
  return {
    creative_id: c.id, creative_version: c.version, manifest, manifest_sha256: fakeHash(sim.hash_prefix, JSON.stringify(manifest)),
    approvable: !blockers.length, blockers, adjudications_required: adjudications, latest_sequence: reviewDecisions(req, c).length,
  };
}

/** Why a recorded approval no longer covers what would be published. */
function reviewStale(req: MockRequest, c: MockCreative, a: ApprovalRead): Schemas['StaleReason'][] {
  const out: Schemas['StaleReason'][] = [];
  if (Date.now() > Date.parse(a.expires_at ?? '')) out.push('EXPIRED');
  if (a.sequence < reviewDecisions(req, c).length) out.push('SUPERSEDED');
  if (a.creative_version !== c.version) out.push('CONTENT_CHANGED');
  else {
    const now = reviewManifest(req, c, a.manifest.placement.channel_account_id);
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
function reviewEffective(req: MockRequest, c: MockCreative): Schemas['EffectiveApproval'] {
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

/* ---------- Publishing helpers (NRC-14, NRC-49) ---------- */

interface FakePublication { key: string | null; payload: string | null; pub: PublicationRead }

const RESIDUAL_RISK = 'Meta may already show this post. It cannot be withdrawn from this app (removal is not built yet); remove it on the Facebook Page if needed.';

function newAttempt(number: number, trigger: 'create' | 'retry', state: Schemas['PublicationState'], dueAt: string, createdAt: string): Schemas['PublicationAttemptRead'] {
  return {
    attempt_id: crypto.randomUUID(), number, state, trigger, due_at: dueAt, validating_at: null, submitted_at: null, finished_at: null, due_to_submit_ms: null,
    provider_post_id: null, provider_media_id: null, provider_trace_id: null, simulated: false, failure_code: null, failure_message: null,
    provider_container_id: null, provider_child_ids: [], publish_requested_at: null,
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

function publicationOf(req: MockRequest, a: ApprovalRead, o: { id: string; at: string; publish_now: boolean; local: string | null; timezone: string | null; dispatch_at: string; state: Schemas['PublicationState'] }): PublicationRead {
  const asset = a.manifest.asset?.asset_id ?? null;
  return {
    publication_id: o.id, creative_id: a.creative_id, creative_version: a.creative_version, approval_id: a.approval_id, approval_manifest_hash: a.manifest_sha256,
    channel_account_id: a.manifest.placement.channel_account_id ?? '', channel: 'facebook', content_type: asset ? 'image' : 'text', asset_id: asset, asset_ids: asset ? [asset] : [],
    state: o.state, state_code: null, state_message: null, version: 1, publish_now: o.publish_now, scheduled_local_time: o.local, timezone: o.timezone,
    dispatch_at: o.dispatch_at, provider_post_id: null, permalink_url: null, simulated: false, published_at: null, unknown_since: null,
    created_by: req.user.user_id, created_at: o.at, updated_at: o.at, cancelled_at: null, residual_risk: null,
    attempts: [newAttempt(1, 'create', o.state, o.dispatch_at, o.at)],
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
  const c = store(req).get(p.creative_id);
  const approval = c && reviewDecisions(req, c).find((d) => d.approval.approval_id === p.approval_id)?.approval;
  const stale = c && approval ? reviewStale(req, c, approval) : (['SUPERSEDED'] as Schemas['StaleReason'][]);
  Object.assign(last, { validating_at: at });
  if (stale.length) {
    const message = `The approval is no longer fresh (${stale.join(', ')}). Nothing was sent to Meta.`;
    Object.assign(p, { state: 'BLOCKED', state_code: 'APPROVAL_NOT_FRESH', state_message: message });
    Object.assign(last, { state: 'BLOCKED', finished_at: at, failure_code: 'APPROVAL_NOT_FRESH', failure_message: message });
  } else {
    Object.assign(last, { submitted_at: at, due_to_submit_ms: Math.max(0, Date.now() - Date.parse(p.dispatch_at)) });
    markSimulatedPublished(p, last, `104567890123456_9000${Math.floor(Math.random() * 1e12).toString().padStart(12, '0')}`, at, 'submit');
  }
  Object.assign(p, { version: p.version + 1, updated_at: at });
  return p;
}

/** A request the approval guard refuses: the same 409 for create and retry. Null when the approval still holds. */
function approvalRefusal(req: MockRequest, creativeId: string, approvalId: string): Response | null {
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
  const c = b.creative_id ? store(req).get(b.creative_id) : undefined;
  if (c?.tenant_id !== req.tenantId) return problem(404, 'NOT_FOUND', 'Creative or account not found or not visible.');
  const earlier = publications(req).find((r) => r.key === key);
  if (earlier) {
    return earlier.payload === JSON.stringify(b) ? json(202, settlePublication(req, earlier)) : problem(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used for a different request.');
  }
  if (!b.channel_account_id || !reviewAccounts(req).some((a) => a.id === b.channel_account_id)) return problem(404, 'NOT_FOUND', 'Creative or account not found or not visible.');
  const errs: FieldError[] = [];
  if (typeof b.publish_now !== 'boolean') errs.push({ loc: ['body', 'publish_now'], msg: 'Say whether to publish now.', type: 'missing' });
  if (!b.content_type) errs.push({ loc: ['body', 'content_type'], msg: 'Say what kind of post it is.', type: 'missing' });
  else if (b.content_type !== 'text' && !b.asset_id) errs.push({ loc: ['body', 'asset_id'], msg: 'A post with an image or video needs its asset.', type: 'missing' });
  if (errs.length) return fieldsProblem(errs);
  const refused = approvalRefusal(req, c.id, b.approval_id ?? '');
  if (refused) return refused;
  const approval = reviewDecisions(req, c).find((d) => d.approval.approval_id === b.approval_id)!.approval;
  if (approval.manifest.placement.channel_account_id !== b.channel_account_id) {
    return problem(409, 'PUBLICATION_NOT_ALLOWED', 'The approval covers a different account or destination. Get an approval for this account.', false,
      { reason: 'APPROVAL_PLACEMENT_MISMATCH', approval_id: approval.approval_id, fields: ['channel_account_id'] });
  }
  if (b.approval_manifest_hash !== approval.manifest_sha256 || b.creative_version !== approval.creative_version || (b.asset_id ?? null) !== (approval.manifest.asset?.asset_id ?? null)) {
    return problem(409, 'PUBLICATION_NOT_ALLOWED', 'The request does not match what was approved: the version, manifest or media differ.', false, { reason: 'APPROVAL_MISMATCH', approval_id: approval.approval_id });
  }
  const when = dispatchOf(b);
  if (when instanceof Response) return when;
  const list = publications(req);
  // Newest first and never the same millisecond twice, so the keyset page's `before` cannot skip one.
  const now = Math.max(Date.now(), (Date.parse(list[0]?.pub.created_at ?? '') || 0) + 1);
  const pub = publicationOf(req, approval, { id: crypto.randomUUID(), at: new Date(now).toISOString(), publish_now: b.publish_now === true, ...when, state: b.publish_now ? 'QUEUED' : 'SCHEDULED' });
  list.unshift({ key, payload: JSON.stringify(b), pub });
  logActivity(req, b.publish_now ? 'queued' : 'scheduled', `${c.id} v${c.version}`, `/marketing/publications/item/${pub.publication_id}`);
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
function findAsset(req: MockRequest, assetId: string): MockAsset | undefined {
  const mine = (a: MockAsset) => a.asset_id === assetId && a.tenant_id === req.tenantId;
  return req.data.ASSETS.find(mine)
    ?? [...mockServer.jobs().values()].filter(jobMadeImage).map((j) => j.asset).find(mine)
    ?? readyUploads(req).map((u) => uploadAsset(req, u)).find(mine);
}

const JOB_DONE_MS = 3200;
/** How long a stop request stays CANCEL_REQUESTED before the fake worker confirms it. */
const JOB_CANCEL_MS = 1200;

/** The job ran to the end without being stopped, so its placeholder picture exists. */
const jobMadeImage = (j: MockJob): boolean => j.cancel_requested_ms === undefined && Date.now() - j.started_ms >= JOB_DONE_MS;

function readJob(j: MockJob): Schemas['JobRead'] {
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
const IMAGE_RESULT: Pick<ValidationRunRead, 'outcome' | 'gates' | 'rule_results' | 'findings' | 'coverage_gaps'> = {
  outcome: 'PASS',
  gates: [{ gate: 'media', outcome: 'PASS' }],
  rule_results: [{ rule_id: 'SIM-IMG-1', rule_version: 1, mandatory: false, result: 'PASS', reason: null }],
  findings: [],
  coverage_gaps: [],
};

/** The asset with a short-lived link: a labelled placeholder picture, clearly not a real generated image. */
function assetRead(a: MockAsset) {
  const { tenant_id: _tenant, ...asset } = a;
  return {
    ...asset,
    download_url: placeholderImage(a.width_px, a.height_px),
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

/* ---------- Client post helpers (NRC-41) ---------- */

const MAX_UPLOAD_BYTES = 200_000_000;
/** Attempts per page of the usage list (NRC-44). */
const USAGE_PAGE = 8;

const findClientPost = (req: MockRequest): MockClientPost | undefined => {
  const p = mockServer.client().posts.get(req.params.id);
  return p?.tenant_id === req.tenantId ? p : undefined;
};

function clientMediaRead(m: MockClientMedia) {
  const { tenant_id: _tenant, origin, ...media } = m;
  const label = m.kind === 'video' ? `Video: ${m.file_name}` : origin === 'ai_fix' ? 'AI fixed image' : m.file_name;
  const note = origin === 'ai_fix' ? 'Simulation: not a real generated image' : 'Simulation stand-in for the uploaded file';
  return { ...media, preview_url: m.state === 'READY' ? placeholderImage(m.width_px ?? 1080, m.height_px ?? 1080, label, note) : null };
}

/** An AI fix as it reads now: queued, then running, then its new picture. "fail" in the instructions makes it fail. */
function readAiFix(f: MockAiFix): AiFix {
  const elapsed = Date.now() - f.started_ms;
  const base = { fix_id: f.fix_id, post_id: f.post_id, post_version: f.post_version, asset_id: f.asset_id, generation_requests: 1, created_at: new Date(f.started_ms).toISOString() };
  if (elapsed < RUNNING_MS) return { ...base, state: elapsed < QUEUED_MS ? 'QUEUED' : 'RUNNING', result: null, error: null };
  if (f.instructions && /\bfail\b/i.test(f.instructions)) return { ...base, state: 'FAILED', result: null, error: 'The new image could not be made. Try again, or replace the file yourself.' };
  return { ...base, state: 'SUCCEEDED', result: clientMediaRead(f.result), error: null };
}

/** Strips the internal fields, puts the files in, and sends the ETag header. */
function clientPostRead(req: MockRequest, status: number, p: MockClientPost) {
  const { tenant_id: _tenant, asset_ids, history: _history, updated_by: _by, ...post } = p;
  const files = mockServer.client().media;
  const media = asset_ids.flatMap((assetId) => { const m = files.get(assetId); return m?.tenant_id === req.tenantId ? [clientMediaRead(m)] : []; });
  return json(status, { ...post, media, generation_requests: p.generation_requests ?? 0 }, { ETag: `"${p.version}"` });
}

/** A post needs a caption or files; files are up to 10 ready images or one ready video, never both. */
function clientContentErrors(req: MockRequest, caption: string | null, assetIds: string[]): FieldError[] {
  const errs: FieldError[] = [];
  if (caption && codePoints(caption) > CAPTION_MAX) errs.push({ loc: ['body', 'caption'], msg: `Shorten the caption to ${CAPTION_MAX} characters.`, type: 'string_too_long' });
  if (!caption?.trim() && !assetIds.length) errs.push({ loc: ['body', 'caption'], msg: 'Add the caption, the files, or both.', type: 'missing' });
  const files = assetIds.map((assetId) => mockServer.client().media.get(assetId));
  if (files.some((m) => m?.tenant_id !== req.tenantId || m.state !== 'READY')) {
    errs.push({ loc: ['body', 'asset_ids'], msg: 'Remove the files that are not ready.', type: 'value_error' });
  }
  const videos = files.filter((m) => m?.kind === 'video').length;
  if (videos && (videos > 1 || files.length > 1)) errs.push({ loc: ['body', 'asset_ids'], msg: 'A post holds images or one video, not both.', type: 'value_error' });
  if (!videos && files.length > 10) errs.push({ loc: ['body', 'asset_ids'], msg: 'A carousel holds up to 10 images.', type: 'value_error' });
  return errs;
}

/**
 * The fake combined check. It proves nothing about compliance: the caption is
 * checked with the placeholder rules; for an image or video only the words in
 * its file name stand in for the text read from it; pictures, audio and
 * scenes are not inspected. A video is never passed. No generation request is made.
 */
function clientCheckOf(req: MockRequest, post: MockClientPost): MockClientCheck {
  const rules = req.data.VALIDATION_RULES;
  const files = mockServer.client().media;
  const parts: ClientCheck['parts'] = [];
  if (post.caption) {
    const r = evaluate(post.caption, rules);
    // A visibly fake replacement, so the comparison and accept steps can be tried; real wording comes from NRC-11.
    const findings = r.findings.map((f) => ({ ...f, replacement_text: f.text_span && f.suggested_correction ? '[approved wording]' : null }));
    parts.push({ target: 'caption', asset_id: null, state: 'SUCCEEDED', ...r, findings });
  }
  for (const assetId of post.asset_ids) {
    const m = files.get(assetId);
    if (!m) continue;
    const read = m.file_name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
    const r = evaluate(read, rules.filter((x) => x.check.kind === 'phrases'));
    const findings = r.findings.map((f) => ({
      ...f, text_span: null,
      image_region: m.kind === 'image' ? { x: 0.12, y: 0.55, width: 0.76, height: 0.22 } : null,
      region_source: m.kind === 'image' ? ('model_estimate' as const) : null,
      time_range: m.kind === 'video' ? { start_s: 3, end_s: 6 } : null,
    }));
    if (m.kind === 'image') {
      parts.push({
        target: 'image', asset_id: assetId, state: 'SUCCEEDED', ...r, findings,
        coverage_gaps: [{ rule_id: null, reason: 'Simulation: only the text on the image is checked; the picture itself is not inspected.' }],
      });
    } else {
      parts.push({
        target: 'video', asset_id: assetId, state: 'SUCCEEDED', outcome: r.outcome === 'FAIL' ? 'FAIL' : 'NEEDS_REVIEW', gates: [{ gate: 'media', outcome: r.outcome === 'FAIL' ? 'FAIL' : 'NEEDS_REVIEW' }],
        rule_results: [...r.rule_results, { rule_id: 'SIM-VID-1', rule_version: 1, mandatory: true, result: 'UNABLE_TO_ASSESS', reason: 'Video checks (audio, on-screen text and scenes) are not available yet.' }],
        findings,
        coverage_gaps: [{ rule_id: 'SIM-VID-1', reason: 'Video checks (audio, on-screen text and scenes) are not available yet. A person must review the video.' }],
      });
    }
  }
  const outcomes = parts.map((p) => p.outcome);
  const outcome = outcomes.includes('FAIL') ? 'FAIL' : outcomes.includes('NEEDS_REVIEW') ? 'NEEDS_REVIEW' : 'PASS';
  const study = (req.data.STUDIES[post.tenant_id] ?? []).find((s) => s.study_id === post.study_id);
  return {
    tenant_id: post.tenant_id, post_id: post.id, started_ms: Date.now(),
    final: {
      check_id: `sim-check-${crypto.randomUUID().slice(0, 8)}`, post_id: post.id, post_version: post.version,
      state: 'SUCCEEDED', outcome, is_current: true, evaluated_at: null,
      study_snapshot_version: study?.version ?? 1, policy_bundle_version: req.data.POLICY_BUNDLE_VERSION,
      parts, generation_requests: 0,
    },
  };
}

/** The check as it reads now: queued, then running, then its result. Not current once the post moved on. */
function readClientCheck(c: MockClientCheck, post: MockClientPost): ClientCheck {
  const elapsed = Date.now() - c.started_ms;
  const is_current = c.final.post_version === post.version;
  if (elapsed < RUNNING_MS) {
    return {
      ...c.final, state: elapsed < QUEUED_MS ? 'QUEUED' : 'RUNNING', outcome: null, is_current, evaluated_at: null,
      parts: c.final.parts.map((p) => ({ ...p, state: 'RUNNING', outcome: null, gates: [], rule_results: [], findings: [], coverage_gaps: [] })),
    };
  }
  return { ...c.final, is_current, evaluated_at: new Date(c.started_ms + RUNNING_MS).toISOString() };
}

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
      channel_label: `${c.channel === 'instagram' ? 'Instagram' : 'Facebook'} · Feed image`,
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
    prompt_preview: [...c.current_prompt].slice(0, 80).join(''), updated_at: c.updated_at, created_at: c.created_at, created_by: c.created_by,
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

  // A file sent to simulation storage: like a signed address, it needs no token. Nothing is kept but the arrival.
  if (method === 'PUT' && path.startsWith(SIM_STORAGE)) {
    simStored.add(decodeURIComponent(path.slice(SIM_STORAGE.length)));
    return new Response(null, { status: 200 });
  }

  const token = headers.get('Authorization')?.replace(/^Bearer /, '') ?? '';
  const data = await loadMockData();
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
