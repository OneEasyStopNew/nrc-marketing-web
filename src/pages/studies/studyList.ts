import type { StudyAvailability, StudySearchQuery, StudySort } from '@/api/studies';

/**
 * The Studies list (8 Dec 2026): numbered pages with a total, a search, an availability filter,
 * a date range for the approved facts and an order, all answered by the studies search
 * (POST /studies/search), so the list stays fast however many studies there are.
 */

export const STUDY_ORDERS = [
  { value: 'title-asc', label: 'Study, A to Z', sort: 'title', direction: 'asc' },
  { value: 'title-desc', label: 'Study, Z to A', sort: 'title', direction: 'desc' },
  { value: 'approved-desc', label: 'Facts approved, newest first', sort: 'approved_at', direction: 'desc' },
  { value: 'approved-asc', label: 'Facts approved, oldest first', sort: 'approved_at', direction: 'asc' },
] as const satisfies readonly { value: string; label: string; sort: StudySort; direction: 'asc' | 'desc' }[];
export type StudyOrder = (typeof STUDY_ORDERS)[number]['value'];

export interface StudiesChoice {
  search: string;
  availability: StudyAvailability | undefined;
  approvedFrom: string | undefined;
  approvedTo: string | undefined;
  order: StudyOrder;
  /** The page, from 1. */
  page: number;
  pageSize: StudySearchQuery['page_size'];
}

/** The search for one page, with only the filters that are set. */
export function studiesQuery(c: StudiesChoice): StudySearchQuery {
  const order = STUDY_ORDERS.find((o) => o.value === c.order) ?? STUDY_ORDERS[0];
  const q = c.search.trim();
  return {
    ...(q ? { q } : {}),
    ...(c.availability ? { availability: [c.availability] } : {}),
    ...(c.approvedFrom ? { approved_from: c.approvedFrom } : {}),
    ...(c.approvedTo ? { approved_to: c.approvedTo } : {}),
    sort: order.sort,
    direction: order.direction,
    page: c.page,
    page_size: c.pageSize,
  };
}
