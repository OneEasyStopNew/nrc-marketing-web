import { describe, expect, it } from 'vitest';
import { DEFAULT_PAGE_SIZE, pageOf, readPage, readPageSize, readSort, sortParam } from './listState';

describe('reading a list page from the address', () => {
  it('starts at page 1 and keeps a whole page number of 1 or more', () => {
    expect(readPage(null)).toBe(1);
    expect(readPage('3')).toBe(3);
    for (const bad of ['0', '-2', '1.5', 'abc', '', '99999999999']) expect(readPage(bad)).toBe(1);
  });

  it('takes only the offered page sizes', () => {
    expect(readPageSize(null)).toBe(DEFAULT_PAGE_SIZE);
    expect(readPageSize('50')).toBe(50);
    expect(readPageSize('10')).toBe(10);
    expect(readPageSize('30')).toBe(30);
    // 100 is no longer offered (4 Dec 2026): it falls back to the default.
    expect(readPageSize('100')).toBe(DEFAULT_PAGE_SIZE);
    expect(readPageSize('5000')).toBe(DEFAULT_PAGE_SIZE);
    expect(readPageSize('ten')).toBe(DEFAULT_PAGE_SIZE);
  });

  it('reads a sort as column.direction, and only for sortable columns', () => {
    const keys = ['updated_at', 'created_at'] as const;
    const fallback = { sortKey: 'updated_at', direction: 'descending' } as const;
    expect(readSort('created_at.asc', keys, fallback)).toEqual({ sortKey: 'created_at', direction: 'ascending' });
    expect(readSort('updated_at.desc', keys, fallback)).toEqual(fallback);
    expect(readSort('password.asc', keys, fallback)).toEqual(fallback);
    expect(readSort('created_at.sideways', keys, fallback)).toEqual(fallback);
    expect(readSort(null, keys, fallback)).toEqual(fallback);
  });

  it('writes the sort back in the same shape', () => {
    expect(sortParam({ sortKey: 'created_at', direction: 'ascending' })).toBe('created_at.asc');
    expect(sortParam({ sortKey: 'updated_at', direction: 'descending' })).toBe('updated_at.desc');
  });
});

describe('cutting a list into pages', () => {
  const rows = Array.from({ length: 45 }, (_, i) => i + 1);

  it('returns the rows of the page and the total', () => {
    expect(pageOf(rows, 1, 20)).toEqual({ items: rows.slice(0, 20), total: 45, page: 1, page_size: 20 });
    expect(pageOf(rows, 3, 20).items).toEqual([41, 42, 43, 44, 45]);
  });

  it('moves a page past the end back to the last page', () => {
    expect(pageOf(rows, 9, 20)).toMatchObject({ page: 3, items: [41, 42, 43, 44, 45] });
  });

  it('gives page 1 for an empty list', () => {
    expect(pageOf([], 4, 20)).toEqual({ items: [], total: 0, page: 1, page_size: 20 });
  });
});
