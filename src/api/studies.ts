import { http } from './http';
import * as S from './schemas.gen';

/**
 * Studies and their approved snapshots (API main). Every member of the organisation may read
 * them. The list is ordered by title and paged with the last study's id; snapshot history is
 * newest first and paged with the last version number. Neither list has a search, filter or total.
 */

export type StudyRead = S.StudyRead;
export type StudyAvailability = S.StudyAvailability;
export type StudySnapshotRead = S.StudySnapshotRead;

/**
 * A search of the studies, one numbered page at a time, with the total of every match
 * (POST /studies/search, API #80), following "Paging, filters and sort" in docs/contracts/workspace.md.
 * Dates are whole UTC days, both ends included. Real builds run it once the flag
 * config/inDevelopment.ts studySearch is off (after API #80 is on main); the simulation always does.
 */
export type StudySort = S.StudySearchQuery['sort'];
export type StudySearchQuery = S.StudySearchQuery;
export const StudySearchPage = S.StudySearchPage;
export type StudySearchPage = S.StudySearchPage;

export const studiesApi = {
  list: async (q: { cursor?: string; limit?: number } = {}, signal?: AbortSignal): Promise<S.StudyPage> =>
    http.get('/studies', S.StudyPage, { query: { cursor: q.cursor, limit: q.limit }, signal }),
  search: async (query: StudySearchQuery, signal?: AbortSignal): Promise<StudySearchPage> =>
    http.post('/studies/search', StudySearchPage, query, { signal }),
  get: async (studyId: string, signal?: AbortSignal): Promise<S.StudyRead> =>
    http.get(`/studies/${encodeURIComponent(studyId)}`, S.StudyRead, { signal }),
  snapshots: async (studyId: string, q: { cursor?: number; limit?: number } = {}, signal?: AbortSignal): Promise<S.StudySnapshotPage> =>
    http.get(`/studies/${encodeURIComponent(studyId)}/snapshots`, S.StudySnapshotPage, { query: { cursor: q.cursor, limit: q.limit }, signal }),
};
