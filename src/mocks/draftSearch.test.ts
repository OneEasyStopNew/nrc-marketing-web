import { describe, expect, it } from 'vitest';
import type { DraftQuery, DraftSummary } from '@/api/workspace';
import { searchDraftRows } from './draftSearch';

const row = (id: string, o: Partial<DraftSummary>): DraftSummary => ({
  id, study_id: 'st-a', study_title: 'Study A', version: 1, prompt_preview: `Brief ${id}`,
  updated_at: '2026-11-01T10:00:00Z', created_at: '2026-10-01T10:00:00Z', created_by: 'sim-creator',
  validation: 'NOT_RUN', review: 'NOT_SUBMITTED', has_image: false, ...o,
});

const ROWS: DraftSummary[] = [
  row('a', { validation: 'PASS', updated_at: '2026-11-05T10:00:00Z', created_at: '2026-10-05T10:00:00Z', prompt_preview: 'Calm waiting room' }),
  row('b', { validation: 'FAIL', updated_at: '2026-11-03T10:00:00Z', created_at: '2026-10-09T10:00:00Z', prompt_preview: 'A guaranteed result', review: 'PENDING' }),
  row('c', { validation: 'NEEDS_REVIEW', updated_at: '2026-11-04T23:30:00Z', created_at: '2026-10-02T10:00:00Z', study_id: 'st-c', study_title: 'Study C', created_by: 'sim-admin' }),
  row('d', { validation: 'PASS', updated_at: '2026-10-20T10:00:00Z', created_at: '2026-09-01T10:00:00Z', prompt_preview: 'Bright clinic' }),
];

const q = (o: Partial<DraftQuery> = {}): DraftQuery => ({ sort: 'updated_at', direction: 'desc', page: 1, page_size: 20, ...o });
const ids = (rows: DraftSummary[]) => rows.map((r) => r.id);

describe('searching drafts in the test API', () => {
  it('sorts by last update, newest first, by default', () => {
    expect(ids(searchDraftRows(ROWS, q()).items)).toEqual(['a', 'c', 'b', 'd']);
  });

  it('sorts by created date or brief, either way', () => {
    expect(ids(searchDraftRows(ROWS, q({ sort: 'created_at', direction: 'asc' })).items)).toEqual(['d', 'c', 'a', 'b']);
    expect(ids(searchDraftRows(ROWS, q({ sort: 'prompt_preview', direction: 'asc' })).items)).toEqual(['b', 'c', 'd', 'a']);
  });

  it('filters by check result and review, and counts every check result for the tabs', () => {
    const page = searchDraftRows(ROWS, q({ validation: ['PASS'] }));
    expect(ids(page.items)).toEqual(['a', 'd']);
    expect(page.total).toBe(2);
    // The counts ignore the check-result filter, so every tab shows its own number.
    expect(page.counts).toEqual({ PASS: 2, FAIL: 1, NEEDS_REVIEW: 1 });
    expect(ids(searchDraftRows(ROWS, q({ review: ['PENDING'] })).items)).toEqual(['b']);
  });

  it('filters by study, person and date ranges with both ends included', () => {
    expect(ids(searchDraftRows(ROWS, q({ study_id: 'st-c' })).items)).toEqual(['c']);
    expect(ids(searchDraftRows(ROWS, q({ created_by: 'sim-admin' })).items)).toEqual(['c']);
    expect(ids(searchDraftRows(ROWS, q({ updated_from: '2026-11-03', updated_to: '2026-11-04' })).items)).toEqual(['c', 'b']);
    expect(ids(searchDraftRows(ROWS, q({ created_from: '2026-10-05' })).items)).toEqual(['a', 'b']);
  });

  it('searches the brief, the study and the person, ignoring case', () => {
    expect(ids(searchDraftRows(ROWS, q({ q: 'GUARANTEED' })).items)).toEqual(['b']);
    expect(ids(searchDraftRows(ROWS, q({ q: 'study c' })).items)).toEqual(['c']);
    expect(searchDraftRows(ROWS, q({ q: '   ' })).total).toBe(4);
  });

  it('returns one page and the total', () => {
    const page = searchDraftRows(ROWS, q({ page: 2, page_size: 3 }));
    expect(ids(page.items)).toEqual(['d']);
    expect(page).toMatchObject({ total: 4, page: 2, page_size: 3 });
  });
});
