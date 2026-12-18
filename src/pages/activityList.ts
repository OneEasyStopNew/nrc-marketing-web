import type { ActivityQuery } from '@/api/workspace';
import { apiPageOf, rowsOnPage, TEN_A_PAGE, TEN_A_PAGE_API_SIZE } from '@/lib/tenAPage';

/** The page sizes of Recent activity. The search takes 20 or more a page, so 10 is half an API page (tenAPage.ts). */
export const ACTIVITY_SIZES = [TEN_A_PAGE, 20, 50] as const;

/** Recent activity on Home (3 Dec 2026): 10 a page to start, with a search, the days and the order, answered by POST /activity/search. */

export interface ActivityChoice {
  search: string;
  /** YYYY-MM-DD, both ends included. */
  from: string | undefined;
  to: string | undefined;
  order: 'newest' | 'oldest';
  /** The screen page, from 1. */
  page: number;
  /** Rows a screen page holds: one of ACTIVITY_SIZES. */
  size: number;
}

/** The rows of a screen page, from the API page that holds it. */
export const activityOnPage = <T>(apiRows: readonly T[], page: number, size: number): readonly T[] =>
  size === TEN_A_PAGE ? rowsOnPage(apiRows, page) : apiRows;

export function activityQuery(c: ActivityChoice): ActivityQuery {
  const q = c.search.trim();
  return {
    ...(q ? { q } : {}),
    ...(c.from ? { from: c.from } : {}),
    ...(c.to ? { to: c.to } : {}),
    sort: 'at',
    direction: c.order === 'oldest' ? 'asc' : 'desc',
    page: c.size === TEN_A_PAGE ? apiPageOf(c.page) : c.page,
    page_size: c.size === TEN_A_PAGE ? TEN_A_PAGE_API_SIZE : c.size,
  };
}
