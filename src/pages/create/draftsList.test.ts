import { describe, expect, it } from 'vitest';
import { DRAFTS_PER_PAGE, draftsQuery, draftsOnPage } from './draftsList';

/** "Your drafts" on Create post (3 Dec 2026): 10 a page, searched and filtered by the API. */

const base = { search: '', check: undefined, study: undefined, updatedFrom: undefined, updatedTo: undefined, order: 'updated-desc' as const, page: 1 };

describe('draftsQuery', () => {
  it('asks the API for pages of 20 (the sizes it takes) and shows 10 of them a page', () => {
    expect(DRAFTS_PER_PAGE).toBe(10);
    expect(draftsQuery({ ...base, page: 1 })).toMatchObject({ page: 1, page_size: 20, sort: 'updated_at', direction: 'desc' });
    expect(draftsQuery({ ...base, page: 2 })).toMatchObject({ page: 1, page_size: 20 });
    expect(draftsQuery({ ...base, page: 3 })).toMatchObject({ page: 2, page_size: 20 });
  });
  it('sends only the filters that are set', () => {
    expect(draftsQuery(base)).toEqual({ sort: 'updated_at', direction: 'desc', page: 1, page_size: 20 });
    expect(draftsQuery({ ...base, search: '  clinic ', check: 'FAIL', study: 's1', updatedFrom: '2026-12-01', updatedTo: '2026-12-03' }))
      .toMatchObject({ q: 'clinic', validation: ['FAIL'], study_id: 's1', updated_from: '2026-12-01', updated_to: '2026-12-03' });
  });
  it('turns each order into the API sort', () => {
    expect(draftsQuery({ ...base, order: 'updated-asc' })).toMatchObject({ sort: 'updated_at', direction: 'asc' });
    expect(draftsQuery({ ...base, order: 'created-desc' })).toMatchObject({ sort: 'created_at', direction: 'desc' });
    expect(draftsQuery({ ...base, order: 'brief-asc' })).toMatchObject({ sort: 'prompt_preview', direction: 'asc' });
  });
});

describe('draftsOnPage', () => {
  const rows = Array.from({ length: 20 }, (_, i) => i + 1);
  it('takes the first or second half of the API page', () => {
    expect(draftsOnPage(rows, 1)).toEqual(rows.slice(0, 10));
    expect(draftsOnPage(rows, 2)).toEqual(rows.slice(10, 20));
    expect(draftsOnPage(rows.slice(0, 4), 3)).toEqual([1, 2, 3, 4]);
  });
});
