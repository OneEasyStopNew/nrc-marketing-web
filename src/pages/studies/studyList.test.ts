import { describe, expect, it } from 'vitest';
import { STUDY_ORDERS, studiesQuery, type StudiesChoice } from './studyList';

/** The Studies list asks the studies search for one page, with only the filters that are set. */

const none: StudiesChoice = { search: '', availability: undefined, approvedFrom: undefined, approvedTo: undefined, order: 'title-asc', page: 1, pageSize: 10 };

describe('studiesQuery', () => {
  it('asks for the first page by title, A to Z, when nothing is chosen', () => {
    expect(studiesQuery(none)).toEqual({ sort: 'title', direction: 'asc', page: 1, page_size: 10 });
  });

  it('sends only the filters that are set, with the search trimmed', () => {
    expect(studiesQuery({ ...none, search: '  blood pressure ', availability: 'recruiting', approvedFrom: '2026-11-01', approvedTo: '2026-11-30', page: 3, pageSize: 20 }))
      .toEqual({ q: 'blood pressure', availability: ['recruiting'], approved_from: '2026-11-01', approved_to: '2026-11-30', sort: 'title', direction: 'asc', page: 3, page_size: 20 });
  });

  it('leaves out a search of only spaces', () => {
    expect(studiesQuery({ ...none, search: '   ' })).not.toHaveProperty('q');
  });

  it('turns each order into a sort field and a direction', () => {
    expect(STUDY_ORDERS.map((o) => [o.value, o.sort, o.direction])).toEqual([
      ['title-asc', 'title', 'asc'],
      ['title-desc', 'title', 'desc'],
      ['approved-desc', 'approved_at', 'desc'],
      ['approved-asc', 'approved_at', 'asc'],
    ]);
    expect(studiesQuery({ ...none, order: 'approved-desc' })).toMatchObject({ sort: 'approved_at', direction: 'desc' });
  });
});
