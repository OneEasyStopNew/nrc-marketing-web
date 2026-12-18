import type { DraftQuery, DraftSort, DraftValidation } from '@/api/workspace';

/**
 * "Your drafts" on Create post (3 Dec 2026): a search, filters and an order, all answered a page at a
 * time by the drafts search (POST /creatives/search), which takes 10, 20, 30 or 50 a page.
 */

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
  /** Drafts a page holds: one of PAGE_SIZES. */
  size: number;
}

/** The API search for a page, with only the filters that are set. */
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
    page: c.page,
    page_size: c.size,
  };
}
