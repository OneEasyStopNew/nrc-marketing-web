import { describe, expect, it } from 'vitest';
import { PublicationState } from '@/api/workspace';
import { monthRange, needsRecordTime, plainReason, publicationQueryOf, VIEW_STATES, whenShown, whyOf } from './pubList';

describe('why a post failed or stopped', () => {
  it('leaves out the technical details at the end, and keeps the words', () => {
    expect(plainReason('Get a new approval. {"approval_id": "x", "stale_reasons": ["POLICY_CHANGED"]}')).toBe('Get a new approval.');
    expect(plainReason('Confirm your identity {first}.')).toBe('Confirm your identity {first}.');
  });
  it('uses the error of the account when the post has no reason', () => {
    expect(whyOf({ state_reason: null, channels: [{ error: null }, { error: 'Page not found' }] })).toBe('Page not found');
    expect(whyOf({ state_reason: null, channels: [{ error: null }] })).toBeUndefined();
  });
});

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
      ...base, view: 'history', search: '  clinic ', page: 2, pageSize: 50, sort: { sortKey: 'created_at', direction: 'descending' },
      filters: { channel: 'tiktok', publish_from: '2026-10-01', publish_to: '2026-10-31' },
    })).toEqual({
      view: 'history', channel: ['tiktok'], q: 'clinic', publish_from: '2026-10-01', publish_to: '2026-10-31',
      sort: 'created_at', direction: 'desc', page: 2, page_size: 50,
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

describe('whenShown (History "When", 15 Dec 2026)', () => {
  const sent = { state: 'PUBLISHED', publish_at: null, published_at: undefined, timezone: 'UTC' } as const;
  it('shows the time a post went out, from the search row or else from its own record', () => {
    expect(whenShown({ ...sent, published_at: '2026-12-15T06:12:00Z' }, undefined, false)).toEqual({ kind: 'published', at: '2026-12-15T06:12:00Z' });
    expect(whenShown(sent, { published_at: '2026-12-08T18:39:00Z' }, false)).toEqual({ kind: 'published', at: '2026-12-08T18:39:00Z' });
  });
  it('never says "As soon as possible" for a post that went out', () => {
    expect(whenShown(sent, undefined, true)).toEqual({ kind: 'reading' });
    expect(whenShown(sent, { published_at: null }, false)).toEqual({ kind: 'unknown' });
  });
  it('keeps the planned time, says Not sent for a cancelled post, and As soon as possible only for one still waiting', () => {
    expect(whenShown({ state: 'CANCELLED', publish_at: '2026-12-14T19:28:00', timezone: 'America/New_York' }, undefined, false))
      .toEqual({ kind: 'planned', time: '2026-12-14 19:28', zone: 'America/New_York' });
    expect(whenShown({ state: 'CANCELLED', publish_at: null, timezone: 'UTC' }, undefined, false)).toEqual({ kind: 'not-sent' });
    expect(whenShown({ state: 'QUEUED', publish_at: null, timezone: 'UTC' }, undefined, false)).toEqual({ kind: 'asap' });
  });
  it('reads the record only for a sent post with no time at all', () => {
    expect(needsRecordTime(sent)).toBe(true);
    // A post that failed was tried: it shows when it was due, read from its record.
    expect(needsRecordTime({ state: 'FAILED', publish_at: null })).toBe(true);
    expect(whenShown({ state: 'FAILED', publish_at: null, timezone: 'UTC' }, { published_at: null, dispatch_at: '2026-12-15T06:12:00Z' }, false)).toEqual({ kind: 'due', at: '2026-12-15T06:12:00Z' });
    expect(needsRecordTime({ ...sent, published_at: '2026-12-15T06:12:00Z' })).toBe(false);
    expect(needsRecordTime({ state: 'CANCELLED', publish_at: null })).toBe(false);
  });
});
