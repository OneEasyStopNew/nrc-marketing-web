import type { Schemas } from '@/api/schemas.gen';
import type { StudySnapshot } from '@/api/session';
import type { MockStudy } from './types';
import type { StudySearchQuery } from '@/api/studies';
import { json, problem, type MetaRequest } from './metaAccounts';
import { listQueryProblem, searchList, within } from './listSearch';
import { earlierVersions } from './studyAdmin';
import { formatImage } from './postFormats';

/**
 * Fake studies (API main, app/services/studies.py): every member of the tenant may read them.
 * The list is ordered by title and paged with the last study's id; each study's availability is
 * its latest snapshot read against its recruitment dates now. Snapshot history is newest first,
 * paged with the last version number. The dummy data holds only each study's latest snapshot, so
 * the older versions are that snapshot repeated under its earlier version numbers, one week apart.
 */

/** A study snapshot in dummy data, with the optional fields filled as the API serves them. */
export const studyWire = (s: MockStudy): StudySnapshot => ({
  ...s, study_title_source: s.study_title_source ?? 'source', recruitment_starts_at: s.recruitment_starts_at ?? null, recruitment_ends_at: s.recruitment_ends_at ?? null,
  facts: { ...s.facts, approved_claim_records: s.facts.approved_claim_records ?? [], required_disclosure_records: s.facts.required_disclosure_records ?? [] },
});

/** The API's recruitment_phase: an explicit close wins; otherwise the window is half-open. */
export function availabilityOf(s: StudySnapshot, at: Date): Schemas['StudyAvailability'] {
  if (s.recruitment_status === 'closed') return 'closed';
  if (s.recruitment_starts_at && at < new Date(s.recruitment_starts_at)) return 'not_yet_recruiting';
  if (s.recruitment_ends_at && at >= new Date(s.recruitment_ends_at)) return 'recruitment_ended';
  return 'recruiting';
}

const CONTRACT_LANGUAGES: readonly Schemas['Language'][] = ['en'];
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function studiesOf(req: MetaRequest): StudySnapshot[] {
  return (req.data.STUDIES[req.tenantId ?? ''] ?? []).map(studyWire);
}

function studyRead(s: StudySnapshot): Schemas['StudyRead'] & { internal_draft: boolean; missing_wording: ('approved_claims' | 'required_disclosures')[] } {
  const missing_wording: ('approved_claims' | 'required_disclosures')[] = [];
  if (!s.facts.approved_claims.length) missing_wording.push('approved_claims');
  if (!s.facts.required_disclosures.length) missing_wording.push('required_disclosures');
  return { study_id: s.study_id, title: s.study_title, external_ref: s.study_external_ref, availability: availabilityOf(s, new Date()), latest_snapshot: s,
    internal_draft: missing_wording.length > 0, missing_wording };
}

/** Every version of a study's snapshot, newest first. */
function history(latest: StudySnapshot): StudySnapshot[] {
  return Array.from({ length: latest.version }, (_, i) => {
    const version = latest.version - i;
    if (version === latest.version) return latest;
    return {
      ...latest, version, snapshot_id: `${latest.snapshot_id}-v${version}`,
      approved_at: new Date(new Date(latest.approved_at).getTime() - i * WEEK_MS).toISOString(),
    };
  });
}

const member = (req: MetaRequest): Response | null =>
  req.tenantId && req.user.grants[req.tenantId] ? null : problem(403, 'FORBIDDEN', 'This account cannot work in that organisation.');

/** The limit query parameter, or a 422 when it is out of range. */
function limitOf(req: MetaRequest, fallback: number, max: number): number | Response {
  const raw = req.query.get('limit');
  const n = raw === null ? fallback : Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > max) {
    return problem(422, 'VALIDATION_FAILED', 'Some fields need a fix.', { fields: [{ loc: ['query', 'limit'], msg: `Use a number from 1 to ${max}.`, type: 'less_than_equal' }] });
  }
  return n;
}

/** The API's limits, as in app/schemas/common.py of API main. */
const TEXT_LIMITS: Schemas['TextLimits'] = {
  prompt_max_chars: 4000, caption_max_chars: 2200, image_text_max_chars: 300, image_text_max_lines: 6,
  headline_max_chars: 150, audience_max_chars: 500, visual_instructions_max_chars: 2000,
  destination_url_max_chars: 2048, generation_text_max_chars: 1448,
};

const STUDY_SORTS = ['title', 'approved_at'] as const;

const STUDY_NOT_FOUND = (): Response => problem(404, 'NOT_FOUND', 'Study not found.');

export const STUDY_ROUTES: Record<string, (req: MetaRequest) => Response | Promise<Response>> = {
  'GET /studies': (req) => {
    const denied = member(req);
    if (denied) return denied;
    const limit = limitOf(req, 50, 100);
    if (limit instanceof Response) return limit;
    const all = studiesOf(req).sort((a, b) => a.study_title.localeCompare(b.study_title) || a.study_id.localeCompare(b.study_id));
    const cursor = req.query.get('cursor');
    const start = cursor ? all.findIndex((s) => s.study_id === cursor) + 1 : 0;
    if (cursor && start === 0) return json(200, { items: [], next_cursor: null });
    const rows = all.slice(start, start + limit);
    const more = start + limit < all.length;
    return json(200, { items: rows.map(studyRead), next_cursor: more ? rows[rows.length - 1].study_id : null });
  },

  /* A frontend proposal (api/studies.ts StudySearchQuery) until the API has it. */
  'POST /studies/search': (req) => {
    const denied = member(req);
    if (denied) return denied;
    const raw = (req.body ?? {}) as Partial<StudySearchQuery>;
    // The contract allows null for the optional words and days; null means not given.
    const body = { ...raw, q: raw.q ?? undefined, approved_from: raw.approved_from ?? undefined, approved_to: raw.approved_to ?? undefined };
    const bad = listQueryProblem(body, STUDY_SORTS);
    if (bad) return problem(422, 'VALIDATION_FAILED', 'Some fields need a fix.', { fields: [bad] });
    const rows = studiesOf(req).map(studyRead);
    const wanted = body.availability?.length ? body.availability : null;
    const { counts: _counts, ...page } = searchList(rows, body as typeof body & Pick<StudySearchQuery, 'sort' | 'direction' | 'page' | 'page_size'>, {
      id: (s) => s.study_id,
      text: (s) => `${s.title} ${s.external_ref ?? ''}`,
      keep: (s) => (!wanted || wanted.includes(s.availability)) && within(s.latest_snapshot?.approved_at, body.approved_from, body.approved_to),
      sortValue: (s, key) => (key === 'approved_at' ? s.latest_snapshot?.approved_at ?? '' : s.title),
    });
    return json(200, page);
  },

  'GET /studies/:id': (req) => {
    const denied = member(req);
    if (denied) return denied;
    const s = studiesOf(req).find((x) => x.study_id === req.params.id);
    return s ? json(200, studyRead(s)) : STUDY_NOT_FOUND();
  },

  'GET /capabilities': (req) => {
    const denied = member(req);
    if (denied) return denied;
    const caps: Schemas['PlatformCapabilities'] = {
      // Only the languages the contract knows: the simulation's proposed ones stay on /context.
      languages: req.data.LANGUAGES.filter((l): l is Schemas['Language'] => CONTRACT_LANGUAGES.includes(l as Schemas['Language'])),
      post_formats: req.data.POST_FORMATS.map((f) => ({
        ...f, link_fields: f.link_fields ?? [], refused_fields: f.refused_fields ?? [], ...formatImage(f),
      })),
      call_to_actions: ['learn_more', 'sign_up', 'apply_now', 'contact_us'],
      text_limits: TEXT_LIMITS,
    };
    return json(200, caps);
  },

  'GET /studies/:id/snapshots': (req) => {
    const denied = member(req);
    if (denied) return denied;
    const s = studiesOf(req).find((x) => x.study_id === req.params.id);
    if (!s) return STUDY_NOT_FOUND();
    const limit = limitOf(req, 20, 50);
    if (limit instanceof Response) return limit;
    const before = req.query.get('cursor');
    // A study changed in the simulation keeps its real earlier versions (mocks/studyAdmin.ts).
    const kept = earlierVersions(req.tenantId ?? '', s.study_id);
    const all = kept ? [s, ...kept.map(studyWire)] : history(s);
    const rows = all.filter((x) => before === null || x.version < Number(before));
    const items = rows.slice(0, limit);
    return json(200, { items, next_cursor: rows.length > limit ? items[items.length - 1].version : null });
  },
};
