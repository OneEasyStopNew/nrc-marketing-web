import { z } from 'zod';
import type { PAGE_SIZES } from '@/lib/listState';
import { http } from './http';
import * as S from './schemas.gen';

/**
 * Studies and their approved snapshots (API main). Every member of the organisation may read
 * them. The list is ordered by title and paged with the last study's id; snapshot history is
 * newest first and paged with the last version number. Neither list has a search, filter or total.
 */

/**
 * Who saved a version and how (API #94 after Dinesh's 11 Dec change): recorded_by is the user id
 * from the token, empty for a script import and for anything saved before the change;
 * recorded_at is when it was saved. All three are optional so an API without them still reads.
 */
export const RecordedFields = {
  recorded_by: z.string().nullable().optional(),
  recorded_at: z.string().nullable().optional(),
  recorded_via: z.enum(['script', 'api', 'import']).nullable().optional(),
};
const StudySnapshotListed = S.StudySnapshotRead.extend(RecordedFields);
const StudyListed = S.StudyRead.extend({ latest_snapshot: StudySnapshotListed.nullable() });
export type StudyRead = z.infer<typeof StudyListed>;
const StudyListPage = z.object({ items: z.array(StudyListed), next_cursor: z.string().nullable() });
export type StudyAvailability = S.StudyAvailability;
export type StudySnapshotRead = S.StudySnapshotRead;

/**
 * A search of the studies, one numbered page at a time, with the total of every match
 * (POST /studies/search), following "Paging, filters and sort" in docs/contracts/workspace.md.
 * A frontend proposal (8 Dec 2026) until Dinesh adds it to the API: the Studies page runs it only
 * in simulation (config/inDevelopment.ts studySearch).
 */
export type StudySort = 'title' | 'approved_at';
export interface StudySearchQuery {
  /** Words of the title or the external reference, any case. */
  q?: string;
  availability?: StudyAvailability[];
  /** Latest facts approved on or after this day (YYYY-MM-DD). */
  approved_from?: string;
  /** Latest facts approved on or before this day (YYYY-MM-DD). */
  approved_to?: string;
  sort: StudySort;
  direction: 'asc' | 'desc';
  /** From 1. */
  page: number;
  page_size: (typeof PAGE_SIZES)[number];
}
export const StudySearchPage = z.object({
  items: z.array(StudyListed), total: z.number().int().nonnegative(), page: z.number().int().positive(), page_size: z.number().int().positive(),
});
export type StudySearchPage = z.infer<typeof StudySearchPage>;

/*
 * Adding, editing and importing studies (NRC-73 screen) on Dinesh's API PR #94 (NRC-72,
 * feature/NRC-72-studies-from-the-app, not merged). Admins only (membership:manage). Each save is
 * one snapshot version; earlier versions never change, so a draft keeps the version it was made
 * with. Written from #94's contracts/openapi.json and checked on its own samples
 * (__fixtures__/studies.nrc72.json). Once #94 is in API main, `npm run gen:api` replaces these.
 */

/** A source id or approver: what #94 accepts (letters, digits and . _ : / @ -, starting with a letter or digit). */
export const SAFE_REF = /^[A-Za-z0-9][A-Za-z0-9._:/@-]*$/;
/** A claim or disclosure key: lower case, digits and -, up to 50, kept the same across versions. */
export const WORDING_KEY = /^[a-z0-9][a-z0-9-]{0,49}$/;

export interface Wording { key: string; text: string }
export interface StudyFactsWrite {
  condition: string;
  eligibility_summary: string;
  min_age?: number | null;
  max_age?: number | null;
  /** 1 to 50. */
  sites: string[];
  /** 1 to 50. */
  approved_claims: Wording[];
  /** Up to 20. */
  required_disclosures: Wording[];
  compensation_statement?: string | null;
  contact_url?: string | null;
  protocol_number?: string | null;
  sponsor?: string | null;
}
/** The approved facts of one version. The IRB number is not one of them: it stays on the study's ad settings (NRC-65). */
export interface StudySnapshotWrite {
  title: string;
  recruitment_status: S.RecruitmentStatus;
  recruitment_starts_at?: string | null;
  recruitment_ends_at?: string | null;
  language?: S.Language;
  facts: StudyFactsWrite;
  approved_by: string;
  /** Not in the future. */
  approved_at: string;
}
export interface StudyCreate extends StudySnapshotWrite {
  /** The protocol number in eClinPro, the key the import matches on. Left out: the server gives one starting with "app-". */
  external_ref?: string | null;
}

export const StudySaved = z.object({
  result: z.enum(['created', 'new_version', 'unchanged']),
  study_id: z.string(),
  study_snapshot_id: z.string(),
  version: z.number().int(),
  external_ref: z.string(),
});
export type StudySaved = z.infer<typeof StudySaved>;

export const StudyImportRow = z.object({
  row: z.number().int(),
  external_ref: z.string().nullable(),
  title: z.string().nullable(),
  result: z.enum(['created', 'new_version', 'unchanged', 'refused']),
  version: z.number().int().nullable(),
  study_id: z.string().nullable(),
  reasons: z.array(z.string()),
});
export type StudyImportRow = z.infer<typeof StudyImportRow>;
export const StudyImportReport = z.object({
  committed: z.boolean(),
  file_sha256: z.string(),
  created: z.number().int(),
  new_version: z.number().int(),
  unchanged: z.number().int(),
  refused: z.number().int(),
  rows: z.array(StudyImportRow),
});
export type StudyImportReport = z.infer<typeof StudyImportReport>;
export interface StudyImportRequest {
  /** The file's text, at most 1,000,000 characters. */
  csv: string;
  approved_by: string;
  approved_at: string;
  /** false is a dry run. true saves the file only when no row is refused. */
  commit: boolean;
}
export const StudyImportRun = z.object({
  id: z.string(),
  run_by: z.string(),
  run_at: z.string(),
  file_sha256: z.string(),
  created: z.number().int(),
  new_version: z.number().int(),
  unchanged: z.number().int(),
  refused: z.number().int(),
  refused_whole: z.boolean(),
});
export type StudyImportRun = z.infer<typeof StudyImportRun>;
export const StudyImportRunPage = z.object({ items: z.array(StudyImportRun), next_cursor: z.string().nullable() });

/** A 422 STUDY_FILE_REJECTED: the file was refused before any row was checked. */
export const StudyFileRejected = z.object({
  patient_data_columns: z.array(z.string()).default([]),
  unknown_columns: z.array(z.string()).default([]),
  duplicate_columns: z.array(z.string()).default([]),
  missing_columns: z.array(z.string()).default([]),
});
export type StudyFileRejected = z.infer<typeof StudyFileRejected>;
export const MAX_IMPORT_CHARS = 1_000_000;

/** #94 adds protocol_number and sponsor to the facts it reads back; an older API leaves them out. */
export const StudyFactsRead = S.StudyFacts.extend({ protocol_number: z.string().nullable().optional(), sponsor: z.string().nullable().optional() });
export const StudySnapshotFull = S.StudySnapshotRead.extend({ facts: StudyFactsRead });
export type StudySnapshotFull = z.infer<typeof StudySnapshotFull>;
const StudyReadFull = S.StudyRead.extend({ latest_snapshot: StudySnapshotFull.nullable() });

export const studiesApi = {
  list: async (q: { cursor?: string; limit?: number } = {}, signal?: AbortSignal): Promise<z.infer<typeof StudyListPage>> =>
    http.get('/studies', StudyListPage, { query: { cursor: q.cursor, limit: q.limit }, signal }),
  search: async (query: StudySearchQuery, signal?: AbortSignal): Promise<StudySearchPage> =>
    http.post('/studies/search', StudySearchPage, query, { signal }),
  get: async (studyId: string, signal?: AbortSignal): Promise<S.StudyRead> =>
    http.get(`/studies/${encodeURIComponent(studyId)}`, S.StudyRead, { signal }),
  snapshots: async (studyId: string, q: { cursor?: number; limit?: number } = {}, signal?: AbortSignal): Promise<S.StudySnapshotPage> =>
    http.get(`/studies/${encodeURIComponent(studyId)}/snapshots`, S.StudySnapshotPage, { query: { cursor: q.cursor, limit: q.limit }, signal }),
  /** The study with protocol number and sponsor, for the edit form (#94). */
  getFull: async (studyId: string, signal?: AbortSignal): Promise<z.infer<typeof StudyReadFull>> =>
    http.get(`/studies/${encodeURIComponent(studyId)}`, StudyReadFull, { signal }),
  /** 201 created as version 1; 409 STUDY_SNAPSHOT_REFUSED (details.reason STUDY_EXISTS) when the source id has a study. */
  create: async (body: StudyCreate): Promise<StudySaved> => http.post('/studies', StudySaved, body),
  /** 201 new_version, or 200 unchanged when the facts are the latest version's. */
  saveVersion: async (studyId: string, body: StudySnapshotWrite): Promise<StudySaved> =>
    http.post(`/studies/${encodeURIComponent(studyId)}/snapshots`, StudySaved, body),
  /** A dry run (commit false) or a save; 422 STUDY_FILE_REJECTED refuses the file before any row. */
  importCsv: async (body: StudyImportRequest): Promise<StudyImportReport> => http.post('/studies/import', StudyImportReport, body),
  imports: async (q: { cursor?: string; limit?: number } = {}, signal?: AbortSignal): Promise<z.infer<typeof StudyImportRunPage>> =>
    http.get('/studies/imports', StudyImportRunPage, { query: { cursor: q.cursor, limit: q.limit }, signal }),
};
