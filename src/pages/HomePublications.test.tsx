// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PublicationQuery } from '@/api/workspace';
import { PublicationPages } from './HomePublications';

const asked: PublicationQuery[] = [];
const post = (n: number) => ({
  publication_id: `p${n}`, creative_id: `c${n}`, creative_version: 1, study_title: `Study ${n}`, caption: 'Caption', publish_at: null, timezone: 'UTC',
  state: 'FAILED', state_reason: `Reason ${n}. {"approval_id": "x"}`, created_by: 'u', created_at: '2026-12-15T10:00:00Z',
  channels: [{ account_id: 'a', channel: 'facebook', account_name: 'NRC', format: 'image', state: 'FAILED', permalink: null, error: null }],
});
let total = 12;
vi.mock('./shared/queries', () => ({
  usePublicationSearch: (q: PublicationQuery) => {
    asked.push(q);
    const all = Array.from({ length: q.state?.[0] === 'BLOCKED' ? 2 : total }, (_, i) => post(i + 1));
    return { isPending: false, isError: false, error: null, refetch: vi.fn(), data: { items: all.slice((q.page - 1) * q.page_size, q.page * q.page_size), total: all.length } };
  },
}));
afterEach(() => { cleanup(); asked.length = 0; total = 12; });

const show = () => render(
  <MemoryRouter><PublicationPages query={{ view: 'attention', sort: 'publish_at', direction: 'desc' }} what="posts" href="/all" /></MemoryRouter>,
);
const reasons = () => screen.getAllByText(/^Reason/).map((e) => e.textContent);

describe('PublicationPages', () => {
  it('shows five posts at a time and asks the API for 10 a page', () => {
    show();
    expect(reasons()).toEqual(['Reason 1.', 'Reason 2.', 'Reason 3.', 'Reason 4.', 'Reason 5.']);
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(reasons()).toEqual(['Reason 6.', 'Reason 7.', 'Reason 8.', 'Reason 9.', 'Reason 10.']);
    expect(asked.at(-1)).toMatchObject({ page: 1, page_size: 10 });
    expect(asked.at(-1)?.state).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(reasons()).toEqual(['Reason 11.', 'Reason 12.']);
    expect(asked.at(-1)).toMatchObject({ page: 2, page_size: 10 });
  });

  it('opens the post itself, and never says a failed post goes out as soon as possible', () => {
    show();
    expect(screen.getAllByRole('link').some((a) => a.getAttribute('href') === '/marketing/publications/item/p1')).toBe(true);
    expect(screen.queryByText(/As soon as possible/)).toBeNull();
  });

  it('keeps only the chosen kind, says how many there are, and starts again at the first page', () => {
    show();
    expect(screen.getByRole('radio', { name: 'All 12' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    fireEvent.click(screen.getByRole('radio', { name: 'Blocked 2' }));
    expect(asked.at(-1)).toMatchObject({ view: 'attention', state: ['BLOCKED'], page: 1 });
    expect(reasons()).toEqual(['Reason 1.', 'Reason 2.']);
    fireEvent.click(screen.getByRole('radio', { name: 'Failed 12' }));
    expect(asked.at(-1)).toMatchObject({ state: ['FAILED'], page: 1 });
  });

  it('has no arrows when everything fits', () => {
    total = 3;
    show();
    expect(screen.queryByRole('button', { name: /next/i })).toBeNull();
  });
});
