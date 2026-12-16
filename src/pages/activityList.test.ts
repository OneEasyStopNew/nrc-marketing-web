import { describe, expect, it } from 'vitest';
import { activityOnPage, activityQuery } from './activityList';

/** Recent activity on Home (3 Dec 2026): 10 a page, searched and filtered by the API. */

const base = { search: '', from: undefined, to: undefined, order: 'newest' as const, page: 1, size: 10 };

describe('activityQuery', () => {
  it('asks for the API page that holds the screen page, newest first', () => {
    expect(activityQuery(base)).toEqual({ sort: 'at', direction: 'desc', page: 1, page_size: 20 });
    expect(activityQuery({ ...base, page: 3 })).toMatchObject({ page: 2 });
  });
  it('asks for the page itself when it holds 20 or 50', () => {
    expect(activityQuery({ ...base, page: 3, size: 50 })).toMatchObject({ page: 3, page_size: 50 });
    const rows = Array.from({ length: 20 }, (_, i) => i + 1);
    expect(activityOnPage(rows, 2, 10)).toEqual(rows.slice(10));
    expect(activityOnPage(rows, 2, 20)).toEqual(rows);
  });
  it('sends the search and the days only when set, and oldest first when chosen', () => {
    expect(activityQuery({ ...base, search: ' Sim Reviewer ', from: '2026-11-01', to: '2026-11-30', order: 'oldest' }))
      .toEqual({ q: 'Sim Reviewer', from: '2026-11-01', to: '2026-11-30', sort: 'at', direction: 'asc', page: 1, page_size: 20 });
  });
});
