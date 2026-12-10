import { describe, expect, it } from 'vitest';
import { approvalQueryOf, reviewHref, VIEW_STATES, viewCount } from './queueList';

describe('the Approvals tabs', () => {
  it('give every review state a tab, except drafts never sent', () => {
    expect([...VIEW_STATES.waiting, ...VIEW_STATES.decided, ...VIEW_STATES.stale].sort())
      .toEqual(['APPROVED', 'CHANGES_REQUESTED', 'PENDING', 'REJECTED', 'STALE']);
  });

  it('count a tab from the per-state counts the server sends', () => {
    const counts = { PENDING: 180, APPROVED: 135, CHANGES_REQUESTED: 45, REJECTED: 45, STALE: 45 };
    expect(viewCount(counts, 'waiting')).toBe(180);
    expect(viewCount(counts, 'decided')).toBe(225);
    expect(viewCount(counts, 'stale')).toBe(45);
    expect(viewCount(undefined, 'waiting')).toBeUndefined();
  });
});

describe('approvalQueryOf', () => {
  const base = { view: 'waiting' as const, filters: {}, search: '', page: 1, pageSize: 20, sort: { sortKey: 'submitted_at' as const, direction: 'descending' as const } };

  it('asks for the tab states, newest first, page 1 of 20', () => {
    expect(approvalQueryOf(base)).toEqual({ state: ['PENDING'], sort: 'submitted_at', direction: 'desc', page: 1, page_size: 20 });
  });

  it('narrows the Decided tab to one decision, and ignores a decision outside the tab', () => {
    expect(approvalQueryOf({ ...base, view: 'decided', filters: { decision: 'REJECTED' } }).state).toEqual(['REJECTED']);
    expect(approvalQueryOf({ ...base, filters: { decision: 'REJECTED' } }).state).toEqual(['PENDING']);
  });

  it('sends the check, the dates, a trimmed search and the page', () => {
    expect(approvalQueryOf({
      ...base, search: ' sim-cr-b0003 ', page: 4, pageSize: 50, sort: { sortKey: 'due_at', direction: 'ascending' },
      filters: { check: 'NEEDS_REVIEW', submitted_from: '2026-10-01', submitted_to: '2026-10-31' },
    })).toEqual({
      state: ['PENDING'], validation: ['NEEDS_REVIEW'], q: 'sim-cr-b0003', submitted_from: '2026-10-01', submitted_to: '2026-10-31',
      sort: 'due_at', direction: 'asc', page: 4, page_size: 50,
    });
  });

  it('drops a check word it does not know', () => {
    expect(approvalQueryOf({ ...base, filters: { check: 'MAYBE' } }).validation).toBeUndefined();
  });
});

describe('the link to a review', () => {
  it('opens the post review page by the post id, never by a queue entry id', () => {
    // A version waiting for its first decision has the queue id '<creative_id>:v<version>' (POST /approvals/search).
    expect(reviewHref('0b6c4c1e-8f5d-4f6e-9a57-2f3a1c9d7e10')).toBe('/marketing/approvals/post/0b6c4c1e-8f5d-4f6e-9a57-2f3a1c9d7e10');
  });

  it('escapes what cannot stand in an address', () => {
    expect(reviewHref('a/b c')).toBe('/marketing/approvals/post/a%2Fb%20c');
  });
});
