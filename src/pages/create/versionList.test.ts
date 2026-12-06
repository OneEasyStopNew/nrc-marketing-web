import { describe, expect, it } from 'vitest';
import { versionPage, type VersionFilter } from './versionList';

/** The Versions card's one filter box (3 Dec 2026): search, a day, or the order; 5 a page. */

const v = (version: number, created_at: string) => ({ version, created_at });
// Newest first, as the API lists them.
const ALL = [v(12, '2026-12-03T15:00:00'), v(11, '2026-12-03T09:00:00'), v(10, '2026-12-02T18:00:00'),
  ...[9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => v(n, `2026-11-${String(10 + n).padStart(2, '0')}T10:00:00`))];
const view = (f: Partial<VersionFilter>, page = 1) => versionPage(ALL, { mode: 'search', query: '', date: undefined, order: 'newest', ...f }, page);

describe('versionPage', () => {
  it('shows 5 a page, newest first, with the total', () => {
    const p = view({});
    expect(p.items.map((x) => x.version)).toEqual([12, 11, 10, 9, 8]);
    expect(p.total).toBe(12);
    expect(view({}, 3).items.map((x) => x.version)).toEqual([2, 1]);
  });
  it('searches by the version name, with or without the word "version"', () => {
    expect(view({ query: 'Version 3' }).items.map((x) => x.version)).toEqual([3]);
    expect(view({ query: '1' }).items.map((x) => x.version)).toEqual([12, 11, 10, 1]);
    expect(view({ query: 'version 1' }).items.map((x) => x.version)).toEqual([12, 11, 10, 1]);
    expect(view({ query: '  ' }).total).toBe(12);
  });
  it('keeps the versions saved on the chosen day', () => {
    expect(view({ mode: 'date', date: '2026-12-03' }).items.map((x) => x.version)).toEqual([12, 11]);
    expect(view({ mode: 'date', date: undefined }).total).toBe(12);
  });
  it('turns the order around for oldest first', () => {
    expect(view({ mode: 'order', order: 'oldest' }).items.map((x) => x.version)).toEqual([1, 2, 3, 4, 5]);
  });
  it('only the chosen filter type applies', () => {
    expect(view({ mode: 'order', query: '3', order: 'newest' }).total).toBe(12);
  });
  it('goes back to the last page when the page asked for is past the end', () => {
    expect(view({ query: 'Version 3' }, 4).items.map((x) => x.version)).toEqual([3]);
  });
});
