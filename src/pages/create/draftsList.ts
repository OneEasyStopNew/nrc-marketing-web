import type { DraftQuery, DraftSort, DraftValidation } from '@/api/workspace';
import { apiPageOf, rowsOnPage, TEN_A_PAGE, TEN_A_PAGE_API_SIZE } from '@/lib/tenAPage';

/**
 * "Your drafts" on Create post (3 Dec 2026): 10 drafts a page, with a search, filters and an order,
 * all answered by the drafts search (POST /creatives/search). That API takes 10, 20, 30 or 50 a page
 * (docs/contracts/workspace.md), so one API page of 20 holds two screen pages of 10.
 */

export const DRAFTS_PER_PAGE = TEN_A_PAGE;

export const DRAFT_ORDERS = [
  { value: 'updated-desc', label: 'Last changed, newest first', sort: 'updated_at', direction: 'desc' },
  { value: 'updated-asc', label: 'Last changed, oldest first', sort: 'updated_at', direction: 'asc' },
  { value: 'created-desc', label: 'Created, newest first', sort: 'created_at', direction: 'desc' },
  { value: 'brief-asc', label: 'Brief, A to Z', sort: 'prompt_preview', direction: 'asc' },
] as const satisfies readonly { value: string; label: string; sort: DraftSort; direction: 'asc' | 'desc' }[];
export type DraftOrder = (typeof DRAFT_ORDERS)[number]['value'];

export interface DraftsChoice {
  search: string;
  check: DraftValidation | undefined;
  study: string | undefined;
  updatedFrom: string | undefined;
  updatedTo: string | undefined;
  order: DraftOrder;
  /** The screen page, from 1. */
  page: number;
}

/** The API search for a screen page: the API page of 20 that holds it, with only the filters that are set. */
export function draftsQuery(c: DraftsChoice): DraftQuery {
  const order = DRAFT_ORDERS.find((o) => o.value === c.order) ?? DRAFT_ORDERS[0];
  const q = c.search.trim();
  return {
    ...(q ? { q } : {}),
    ...(c.check ? { validation: [c.check] } : {}),
    ...(c.study ? { study_id: c.study } : {}),
    ...(c.updatedFrom ? { updated_from: c.updatedFrom } : {}),
    ...(c.updatedTo ? { updated_to: c.updatedTo } : {}),
    sort: order.sort,
    direction: order.direction,
    page: apiPageOf(c.page),
    page_size: TEN_A_PAGE_API_SIZE,
  };
}

/** The 10 rows of a screen page from its API page of 20. */
export const draftsOnPage = rowsOnPage;
