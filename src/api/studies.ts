import { z } from 'zod';
import type { PAGE_SIZES } from '@/lib/listState';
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
  items: z.array(S.StudyRead), total: z.number().int().nonnegative(), page: z.number().int().positive(), page_size: z.number().int().positive(),
});
export type StudySearchPage = z.infer<typeof StudySearchPage>;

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
