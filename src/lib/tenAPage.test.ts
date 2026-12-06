import { describe, expect, it } from 'vitest';
import { apiPageOf, rowsOnPage, TEN_A_PAGE, TEN_A_PAGE_API_SIZE } from './tenAPage';

/** Lists that show 10 a page from list searches that take 20, 50 or 100 (docs/contracts/workspace.md). */

describe('ten a page', () => {
  it('one API page of 20 holds two screen pages of 10', () => {
    expect(TEN_A_PAGE).toBe(10);
    expect(TEN_A_PAGE_API_SIZE).toBe(20);
    expect([1, 2, 3, 4, 5].map(apiPageOf)).toEqual([1, 1, 2, 2, 3]);
  });
  it('takes the first or the second half of the API page', () => {
    const rows = Array.from({ length: 20 }, (_, i) => i + 1);
    expect(rowsOnPage(rows, 1)).toEqual(rows.slice(0, 10));
    expect(rowsOnPage(rows, 4)).toEqual(rows.slice(10, 20));
    expect(rowsOnPage(rows.slice(0, 3), 5)).toEqual([1, 2, 3]);
  });
});
