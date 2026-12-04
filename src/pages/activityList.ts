import type { ActivityQuery } from '@/api/workspace';
import { apiPageOf, TEN_A_PAGE_API_SIZE } from '@/lib/tenAPage';

/** Recent activity on Home (3 Dec 2026): 10 a page, with a search, the days and the order, answered by POST /activity/search. */

export interface ActivityChoice {
  search: string;
  /** YYYY-MM-DD, both ends included. */
  from: string | undefined;
  to: string | undefined;
  order: 'newest' | 'oldest';
  /** The screen page, from 1. */
  page: number;
}

export function activityQuery(c: ActivityChoice): ActivityQuery {
  const q = c.search.trim();
  return {
    ...(q ? { q } : {}),
    ...(c.from ? { from: c.from } : {}),
    ...(c.to ? { to: c.to } : {}),
    sort: 'at',
    direction: c.order === 'oldest' ? 'asc' : 'desc',
    page: apiPageOf(c.page),
    page_size: TEN_A_PAGE_API_SIZE,
  };
}
