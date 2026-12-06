/**
 * Lists that show 10 rows a page (Create post's drafts, Home's recent activity; 3 Dec 2026) from
 * list searches that take 20, 50 or 100 a page (docs/contracts/workspace.md): one API page of 20
 * holds two screen pages of 10. The API's total is still the true count.
 */

export const TEN_A_PAGE = 10;
export const TEN_A_PAGE_API_SIZE = 20;

/** The API page (of 20) that holds a screen page (of 10). */
export const apiPageOf = (page: number): number => Math.ceil(page / 2);

/** The 10 rows of a screen page, from its API page of 20. */
export function rowsOnPage<T>(apiRows: readonly T[], page: number): T[] {
  const start = ((page - 1) % 2) * TEN_A_PAGE;
  return apiRows.slice(start, start + TEN_A_PAGE);
}
