import { ApprovalCheck, ReviewState, type ApprovalPage, type ApprovalQuery, type ApprovalSort } from '@/api/workspace';
import type { SortEntry } from '@/lib/listState';

/** The tabs of the review queue and the states each holds. */
export const VIEWS = ['waiting', 'decided', 'stale'] as const;
export type View = (typeof VIEWS)[number];
export const VIEW_STATES: Record<View, ReviewState[]> = {
  waiting: ['PENDING'],
  decided: ['APPROVED', 'CHANGES_REQUESTED', 'REJECTED'],
  stale: ['STALE'],
};

/** A tab's number, from the per-state counts the server sends with every page. */
export function viewCount(counts: ApprovalPage['counts'] | undefined, view: View): number | undefined {
  return counts ? VIEW_STATES[view].reduce((sum, s) => sum + (counts[s] ?? 0), 0) : undefined;
}

/** The filters of the queue, kept in the web address. */
export const QUEUE_FILTER_KEYS = ['view', 'decision', 'check', 'submitted_from', 'submitted_to'] as const;
export const QUEUE_DATE_KEYS = ['submitted_from', 'submitted_to'] as const;
export type QueueFilterKey = (typeof QUEUE_FILTER_KEYS)[number];

/** The search the queue sends for what the person chose. A decision outside the tab is left out. */
export function approvalQueryOf(o: {
  view: View; filters: Partial<Record<QueueFilterKey, string>>; search: string;
  page: number; pageSize: number; sort: SortEntry<ApprovalSort>;
}): ApprovalQuery {
  const f = o.filters;
  const decision = ReviewState.safeParse(f.decision);
  const check = ApprovalCheck.safeParse(f.check);
  const q = o.search.trim();
  return {
    state: decision.success && VIEW_STATES[o.view].includes(decision.data) ? [decision.data] : VIEW_STATES[o.view],
    ...(check.success ? { validation: [check.data] } : {}),
    ...(q ? { q } : {}),
    ...(f.submitted_from ? { submitted_from: f.submitted_from } : {}),
    ...(f.submitted_to ? { submitted_to: f.submitted_to } : {}),
    sort: o.sort.sortKey,
    direction: o.sort.direction === 'ascending' ? 'asc' : 'desc',
    page: o.page,
    page_size: o.pageSize,
  };
}

/**
 * The review page of a post (NRC-12), opened by the post's id. A queue entry's own id is not an
 * address: one waiting for its first decision is '<creative_id>:v<version>' (POST /approvals/search).
 */
export const reviewHref = (creativeId: string, kind: 'creative' | 'client_creative' = 'creative'): string =>
  `/marketing/approvals/${kind === 'client_creative' ? 'client-post' : 'post'}/${encodeURIComponent(creativeId)}`;
/** Publishing one approved post; a checked client post has its own address (API #99). */
export const publishHref = (creativeId: string, kind: 'creative' | 'client_creative' = 'creative'): string =>
  `/marketing/publications/publish/${kind === 'client_creative' ? 'client/' : ''}${encodeURIComponent(creativeId)}`;
