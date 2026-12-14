import type { StudySnapshot } from '@/api/session';
import type { StudyCreate, StudyImportReport, StudyImportRequest, StudyImportRow, StudyImportRun, StudySnapshotWrite, Wording } from '@/api/studies';
import { SAFE_REF, WORDING_KEY } from '@/api/studies';
import type { MockStudy } from './types';
import { json, needCap, problem, type MetaRequest } from './metaAccounts';

/**
 * Fake study admin (Dinesh's API PR #94, NRC-72): add a study, save its next version, check or
 * save a studies CSV, and list the saved imports. Admins only (membership:manage). A save never
 * changes an earlier version; the same facts again are "unchanged". A study added here goes into
 * the tenant's studies, so every member's /context lists it (as #94 grants it to every member).
 * Earlier versions are kept in memory for the page's life.
 */

/** Earlier versions of studies changed in the simulation, newest first, by `${tenant}:${study}`. */
const EARLIER = new Map<string, StudySnapshot[]>();
const RUNS = new Map<string, StudyImportRun[]>();

export const earlierVersions = (tenantId: string, studyId: string): StudySnapshot[] | undefined => EARLIER.get(`${tenantId}:${studyId}`);

const admin = (req: MetaRequest): Response | null => needCap(req, 'membership:manage');
const studiesOf = (req: MetaRequest): MockStudy[] => (req.data.STUDIES[req.tenantId ?? ''] ??= []);
const fake64 = (seed: string): string => Array.from({ length: 64 }, (_, i) => ((seed.charCodeAt(i % Math.max(1, seed.length)) + i) % 16).toString(16)).join('');

/** The facts a save compares, so the same facts twice are "unchanged". */
function factsKey(w: StudySnapshotWrite): string {
  const f = w.facts;
  return JSON.stringify([w.title, w.recruitment_status, w.recruitment_starts_at ?? null, w.recruitment_ends_at ?? null, f.condition, f.eligibility_summary,
    f.min_age ?? null, f.max_age ?? null, f.sites, f.approved_claims, f.required_disclosures, f.compensation_statement ?? null, f.contact_url ?? null,
    f.protocol_number ?? null, f.sponsor ?? null]);
}
function keyOf(s: MockStudy): string {
  const f = s.facts as MockStudy['facts'] & { protocol_number?: string | null; sponsor?: string | null };
  const words = (records: { key: string; text: string }[] | undefined, texts: string[], prefix: string): Wording[] =>
    records?.length ? records.map((r) => ({ key: r.key, text: r.text })) : texts.map((text, i) => ({ key: `${prefix}-${i + 1}`, text }));
  return factsKey({
    title: s.study_title, recruitment_status: s.recruitment_status, recruitment_starts_at: s.recruitment_starts_at ?? null, recruitment_ends_at: s.recruitment_ends_at ?? null,
    approved_by: '', approved_at: '',
    facts: { condition: f.condition, eligibility_summary: f.eligibility_summary, min_age: f.min_age ?? null, max_age: f.max_age ?? null, sites: f.sites,
      approved_claims: words(f.approved_claim_records, f.approved_claims, 'claim'), required_disclosures: words(f.required_disclosure_records, f.required_disclosures, 'disclosure'),
      compensation_statement: f.compensation_statement ?? null, contact_url: f.contact_url ?? null, protocol_number: f.protocol_number ?? null, sponsor: f.sponsor ?? null },
  });
}

/** The #94 checks the form cannot make sure of, as field messages. */
function refused(w: StudySnapshotWrite, allowDraft = false): string[] {
  const out: string[] = [];
  const f = w.facts;
  if (!w.title?.trim()) out.push('title: Field required');
  if (w.title?.startsWith('[SYNTHETIC]')) out.push("title: must not start with '[SYNTHETIC]'");
  if (!f?.condition?.trim()) out.push('facts.condition: Field required');
  if (!f?.eligibility_summary?.trim()) out.push('facts.eligibility_summary: Field required');
  if ((f?.eligibility_summary ?? '').length > 1000) out.push('facts.eligibility_summary: at most 1000 characters');
  if (!f?.sites?.length || f.sites.length > 50) out.push('facts.sites: List should have 1 to 50 items');
  if ((!allowDraft && !f?.approved_claims?.length) || (f?.approved_claims?.length ?? 0) > 50) out.push('facts.approved_claims: List should have at least 1 item after validation, not 0');
  if ((f?.required_disclosures?.length ?? 0) > 20) out.push('facts.required_disclosures: at most 20 items');
  for (const x of [...(f?.approved_claims ?? []), ...(f?.required_disclosures ?? [])]) if (!WORDING_KEY.test(x.key) || !x.text.trim()) out.push(`wording '${x.key}': a key and a text are needed`);
  for (const a of [f?.min_age, f?.max_age]) if (a != null && (!Number.isInteger(a) || a < 0 || a > 120)) out.push('facts age: a whole number from 0 to 120');
  if (f?.min_age != null && f?.max_age != null && f.min_age > f.max_age) out.push('facts.max_age: must not be below min_age');
  if (!SAFE_REF.test(w.approved_by ?? '')) out.push('approved_by: an e-mail address or a record id');
  if (!w.approved_at || new Date(w.approved_at) > new Date()) out.push('approved_at must not be in the future');
  if (w.recruitment_starts_at && w.recruitment_ends_at && w.recruitment_ends_at <= w.recruitment_starts_at) out.push('recruitment_ends_at must be after recruitment_starts_at');
  return out;
}

/** Who saved a version and how, as #94 records it after Dinesh's 11 Dec change. */
interface Recorded { by: string; via: 'api' | 'import' }
const recordedOf = (r: Recorded) => ({ recorded_by: r.by, recorded_at: new Date().toISOString(), recorded_via: r.via });

function snapshotOf(w: StudySnapshotWrite, studyId: string, externalRef: string, version: number, recorded: Recorded, previous?: MockStudy): MockStudy {
  const wording = (rows: Wording[], earlier: { key: string; text: string; version: number }[] | undefined) => rows.map((r) => {
    const before = earlier?.find((x) => x.key === r.key);
    const same = before?.text === r.text;
    return { key: r.key, text: r.text, language: 'en' as const, version: same && before ? before.version : (before?.version ?? 0) + 1, text_sha256: fake64(r.text), approved_by: w.approved_by, approved_at: w.approved_at };
  });
  const f = w.facts;
  const who = recordedOf(recorded);
  return {
    ...who,
    study_id: studyId, study_title: w.title, study_title_source: 'source', study_external_ref: externalRef,
    snapshot_id: crypto.randomUUID(), version, recruitment_status: w.recruitment_status,
    recruitment_starts_at: w.recruitment_starts_at ?? null, recruitment_ends_at: w.recruitment_ends_at ?? null, language: 'en',
    facts: {
      condition: f.condition, eligibility_summary: f.eligibility_summary, min_age: f.min_age ?? null, max_age: f.max_age ?? null, sites: f.sites,
      approved_claims: f.approved_claims.map((x) => x.text), required_disclosures: f.required_disclosures.map((x) => x.text),
      approved_claim_records: wording(f.approved_claims, previous?.facts.approved_claim_records),
      required_disclosure_records: wording(f.required_disclosures, previous?.facts.required_disclosure_records),
      compensation_statement: f.compensation_statement ?? null, contact_url: f.contact_url ?? null,
      protocol_number: f.protocol_number ?? null, sponsor: f.sponsor ?? null,
    } as MockStudy['facts'],
    source_ref: `sim-${fake64(factsKey(w)).slice(0, 12)}`, approved_by: w.approved_by, approved_at: w.approved_at, is_synthetic: false,
  };
}

/** Saves a new version of `s` unless its facts are unchanged; the earlier one is kept. */
function saveNext(req: MetaRequest, s: MockStudy, w: StudySnapshotWrite, commit: boolean, via: Recorded['via']): { result: 'new_version' | 'unchanged'; version: number; snap: MockStudy } {
  if (keyOf(s) === factsKey(w)) return { result: 'unchanged', version: s.version, snap: s };
  const next = snapshotOf(w, s.study_id, s.study_external_ref ?? '', s.version + 1, { by: req.user.user_id, via }, s);
  if (commit) {
    const list = studiesOf(req);
    list[list.indexOf(s)] = next;
    const k = `${req.tenantId}:${s.study_id}`;
    EARLIER.set(k, [s as StudySnapshot, ...(EARLIER.get(k) ?? [])]);
  }
  return { result: 'new_version', version: next.version, snap: next };
}

/* ---------- CSV ---------- */

/** RFC 4180: quoted fields may hold commas, quotes ("") and line breaks. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

const COLUMNS = ['external_ref', 'title', 'recruitment_status', 'condition', 'eligibility_summary', 'sites', 'approved_claims', 'required_disclosures', 'language',
  'recruitment_starts_at', 'recruitment_ends_at', 'min_age', 'max_age', 'compensation_statement', 'contact_url', 'protocol_number', 'sponsor', 'source_ref'];
const REQUIRED = COLUMNS.slice(0, 7);
const PATIENT = /name|birth|dob|phone|e-?mail|address|subject|patient|mrn|ssn/;
const norm = (h: string): string => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

const wordingOf = (cell: string): Wording[] | string =>
  cell.split(/\r?\n/).map((x) => x.trim()).filter(Boolean).map((line) => {
    const at = line.indexOf(':');
    return at > 0 ? { key: line.slice(0, at).trim(), text: line.slice(at + 1).trim() } : { key: '', text: line };
  }) satisfies Wording[];
const dateOf = (v: string): string | null => (!v.trim() ? null : /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? `${v.trim()}T00:00:00Z` : v.trim());
const ageOf = (v: string): number | null => (v.trim() ? Number(v) : null);

function importCsv(req: MetaRequest): Response {
  const denied = admin(req);
  if (denied) return denied;
  const body = (req.body ?? {}) as Partial<StudyImportRequest>;
  if (typeof body.csv !== 'string' || !SAFE_REF.test(body.approved_by ?? '') || !body.approved_at || new Date(body.approved_at) > new Date()) {
    return problem(422, 'VALIDATION_FAILED', 'Some fields need a fix.', { fields: [{ loc: ['body', 'approved_by'], msg: 'Who approved the file, and a date not in the future, are needed.', type: 'value_error' }] });
  }
  const [head = [], ...lines] = parseCsv(body.csv);
  const names = head.map(norm);
  const patient = head.filter((_h, i) => !COLUMNS.includes(names[i]) && PATIENT.test(names[i]));
  const unknown = head.filter((_h, i) => !COLUMNS.includes(names[i]) && !PATIENT.test(names[i]));
  const duplicate = head.filter((_h, i) => names.indexOf(names[i]) !== i);
  const missing = REQUIRED.filter((c) => !names.includes(c));
  if (patient.length || unknown.length || duplicate.length || missing.length) {
    return problem(422, 'STUDY_FILE_REJECTED', patient.length ? 'The file has columns that look like patient data. Export study facts only.' : 'The file has columns this import does not take.',
      { patient_data_columns: patient, unknown_columns: unknown, duplicate_columns: duplicate, missing_columns: missing });
  }
  const at = (row: string[], c: string): string => row[names.indexOf(c)] ?? '';
  const commit = body.commit === true;
  const rows: StudyImportRow[] = [];
  const plans: (() => void)[] = [];
  lines.forEach((r, i) => {
    const external = at(r, 'external_ref').trim();
    const title = at(r, 'title').trim();
    const status = at(r, 'recruitment_status').trim().toLowerCase();
    const w: StudySnapshotWrite = {
      title, recruitment_status: status as 'recruiting', recruitment_starts_at: dateOf(at(r, 'recruitment_starts_at')), recruitment_ends_at: dateOf(at(r, 'recruitment_ends_at')),
      approved_by: body.approved_by ?? '', approved_at: body.approved_at ?? '',
      facts: {
        condition: at(r, 'condition').trim(), eligibility_summary: at(r, 'eligibility_summary').trim(), min_age: ageOf(at(r, 'min_age')), max_age: ageOf(at(r, 'max_age')),
        sites: at(r, 'sites').split(/\r?\n|;/).map((x) => x.trim()).filter(Boolean),
        approved_claims: wordingOf(at(r, 'approved_claims')) as Wording[], required_disclosures: wordingOf(at(r, 'required_disclosures')) as Wording[],
        compensation_statement: at(r, 'compensation_statement').trim() || null, contact_url: at(r, 'contact_url').trim() || null,
        protocol_number: at(r, 'protocol_number').trim() || null, sponsor: at(r, 'sponsor').trim() || null,
      },
    };
    const reasons = refused(w, true);
    if (!external || !SAFE_REF.test(external)) reasons.unshift('external_ref: the study reference is needed');
    if (status !== 'recruiting' && status !== 'closed') reasons.push("recruitment_status: use 'recruiting' or 'closed'");
    const base = { row: i + 2, external_ref: external || null, title: title || null };
    if (reasons.length) { rows.push({ ...base, result: 'refused', version: null, study_id: null, internal_draft: false, missing_wording: [], reasons }); return; }
    // API #94: no approved claims or no required disclosures saves as an internal draft.
    const missing_wording: ('approved_claims' | 'required_disclosures')[] = [];
    if (!w.facts.approved_claims.length) missing_wording.push('approved_claims');
    if (!w.facts.required_disclosures.length) missing_wording.push('required_disclosures');
    const draft = { internal_draft: missing_wording.length > 0, missing_wording };
    const existing = studiesOf(req).find((s) => s.study_external_ref === external);
    if (existing) {
      const r2 = saveNext(req, existing, w, false, 'import');
      rows.push({ ...base, result: r2.result, version: r2.version, study_id: existing.study_id, ...draft, reasons: [] });
      if (r2.result === 'new_version') plans.push(() => { saveNext(req, existing, w, true, 'import'); });
    } else {
      const studyId = crypto.randomUUID();
      rows.push({ ...base, result: 'created', version: 1, study_id: commit ? studyId : null, ...draft, reasons: [] });
      plans.push(() => { studiesOf(req).push(snapshotOf(w, studyId, external, 1, { by: req.user.user_id, via: 'import' })); });
    }
  });
  const count = (k: StudyImportRow['result']): number => rows.filter((r) => r.result === k).length;
  const sha = fake64(body.csv);
  const saved = commit && count('refused') === 0;
  if (saved) plans.forEach((p) => p());
  if (commit) {
    const runs = RUNS.get(req.tenantId ?? '') ?? [];
    runs.unshift({ id: crypto.randomUUID(), run_by: req.user.user_id, run_at: new Date().toISOString(), file_sha256: sha,
      created: count('created'), new_version: count('new_version'), unchanged: count('unchanged'), refused: count('refused'), refused_whole: !saved });
    RUNS.set(req.tenantId ?? '', runs);
  }
  const report: StudyImportReport = { committed: saved, file_sha256: sha, created: count('created'), new_version: count('new_version'), unchanged: count('unchanged'), refused: count('refused'), internal_drafts: rows.filter((r) => r.internal_draft).length, rows };
  return json(200, report);
}

export const STUDY_ADMIN_ROUTES: Record<string, (req: MetaRequest) => Response | Promise<Response>> = {
  'POST /studies': (req) => {
    const denied = admin(req);
    if (denied) return denied;
    const body = (req.body ?? {}) as StudyCreate;
    const reasons = refused(body);
    if (body.external_ref && !SAFE_REF.test(body.external_ref)) reasons.push('external_ref: letters, digits and . _ : / @ - only');
    if (reasons.length) return problem(422, 'VALIDATION_FAILED', 'Some fields need a fix.', { fields: reasons.map((msg) => ({ loc: ['body'], msg, type: 'value_error' })) });
    const external = body.external_ref?.trim() || `app-${crypto.randomUUID().slice(0, 8)}`;
    if (studiesOf(req).some((s) => s.study_external_ref === external)) {
      return problem(409, 'STUDY_SNAPSHOT_REFUSED', `a study with the source id '${external}' already exists; save a new snapshot of it instead`, { reason: 'STUDY_EXISTS', external_ref: external });
    }
    const snap = snapshotOf(body, crypto.randomUUID(), external, 1, { by: req.user.user_id, via: 'api' });
    studiesOf(req).push(snap);
    return json(201, { result: 'created', study_id: snap.study_id, study_snapshot_id: snap.snapshot_id, version: 1, external_ref: external });
  },

  'POST /studies/:id/snapshots': (req) => {
    const denied = admin(req);
    if (denied) return denied;
    const s = studiesOf(req).find((x) => x.study_id === req.params.id);
    if (!s) return problem(404, 'NOT_FOUND', 'Study not found.');
    const body = (req.body ?? {}) as StudySnapshotWrite;
    const reasons = refused(body);
    if (reasons.length) return problem(422, 'VALIDATION_FAILED', 'Some fields need a fix.', { fields: reasons.map((msg) => ({ loc: ['body'], msg, type: 'value_error' })) });
    const r = saveNext(req, s, body, true, 'api');
    return json(r.result === 'unchanged' ? 200 : 201, { result: r.result, study_id: s.study_id, study_snapshot_id: r.snap.snapshot_id, version: r.version, external_ref: s.study_external_ref ?? '' });
  },

  'POST /studies/import': importCsv,

  'GET /studies/imports': (req) => {
    const denied = admin(req);
    if (denied) return denied;
    return json(200, { items: RUNS.get(req.tenantId ?? '') ?? [], next_cursor: null });
  },
};
