import { describe, expect, it } from 'vitest';
import { PublicationState } from '@/api/workspace';
import { monthRange, publicationQueryOf, VIEW_STATES } from './pubList';

describe('the Publications tabs', () => {
  it('offer every status in exactly one tab', () => {
    const all = [...VIEW_STATES.upcoming, ...VIEW_STATES.attention, ...VIEW_STATES.history];
    expect([...all].sort()).toEqual([...PublicationState.options].sort());
    expect(new Set(all).size).toBe(all.length);
  });
});

describe('publicationQueryOf', () => {
  const base = { view: 'upcoming' as const, filters: {}, search: '', page: 1, pageSize: 20, sort: { sortKey: 'publish_at' as const, direction: 'ascending' as const } };

  it('asks for the tab, soonest first, page 1 of 20', () => {
    expect(publicationQueryOf(base)).toEqual({ view: 'upcoming', sort: 'publish_at', direction: 'asc', page: 1, page_size: 20 });
  });

  it('sends a status only when it belongs to the tab', () => {
    expect(publicationQueryOf({ ...base, view: 'attention', filters: { state: 'FAILED' } }).state).toEqual(['FAILED']);
    expect(publicationQueryOf({ ...base, filters: { state: 'FAILED' } }).state).toBeUndefined();
  });

  it('sends the network, the dates, a trimmed search and the page', () => {
    expect(publicationQueryOf({
      ...base, view: 'history', search: '  clinic ', page: 2, pageSize: 100, sort: { sortKey: 'created_at', direction: 'descending' },
      filters: { channel: 'tiktok', publish_from: '2026-10-01', publish_to: '2026-10-31' },
    })).toEqual({
      view: 'history', channel: ['tiktok'], q: 'clinic', publish_from: '2026-10-01', publish_to: '2026-10-31',
      sort: 'created_at', direction: 'desc', page: 2, page_size: 100,
    });
  });

  it('drops a network it does not know', () => {
    expect(publicationQueryOf({ ...base, filters: { channel: 'myspace' } }).channel).toBeUndefined();
  });
});

describe('monthRange', () => {
  it('gives the first and last day of the month of a date', () => {
    expect(monthRange('2026-11-14')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(monthRange('2027-02-03')).toEqual({ from: '2027-02-01', to: '2027-02-28' });
    expect(monthRange('2028-02-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
  });
});
