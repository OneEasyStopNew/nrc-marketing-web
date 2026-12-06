import type { Creative } from '@/api/creatives';
import { DraftValidation, ReviewState, type DraftPage, type DraftQuery, type DraftSort } from '@/api/workspace';
import type { SortEntry } from '@/lib/listState';
import type { RunRef } from './knownRuns';

/**
 * The check a draft's panel opens: the one for the newest version, and the
 * most recent of those. A run with no evaluation time is still running, so it
 * is the newest. `known` are the runs started in this tab (newest first),
 * used when the API does not list the draft's runs.
 */
export function latestRunId(creative: Creative, known: RunRef[]): string | undefined {
  const at = (iso: string | null): number => (iso ? Date.parse(iso) : Infinity);
  const listed = [...(creative.validation_runs ?? [])]
    .sort((a, b) => b.creative_version - a.creative_version || at(b.evaluated_at) - at(a.evaluated_at));
  return listed[0]?.validation_run_id ?? known[0]?.id;
}

/** The tabs of the Validation list. */
export const VALIDATION_FILTERS = [
  { id: 'attention', label: 'Needs attention' },
  { id: 'passed', label: 'Passed' },
  { id: 'all', label: 'All drafts' },
] as const;
export type ValidationFilter = (typeof VALIDATION_FILTERS)[number]['id'];
export const VALIDATION_FILTER_IDS: readonly ValidationFilter[] = VALIDATION_FILTERS.map((f) => f.id);

/** The check results each tab holds. Everything that is not a pass still needs someone: a fix, a decision, a first check or a wait. */
export const TAB_STATES: Record<ValidationFilter, DraftValidation[]> = {
  attention: ['FAIL', 'NEEDS_REVIEW', 'STALE', 'NOT_RUN', 'RUNNING'],
  passed: ['PASS'],
  all: [],
};

/** A tab's number, from the per-result counts the server sends with every page. */
export function tabCount(counts: DraftPage['counts'] | undefined, tab: ValidationFilter): number | undefined {
  if (!counts) return undefined;
  const states = TAB_STATES[tab].length ? TAB_STATES[tab] : (Object.keys(counts) as DraftValidation[]);
  return states.reduce((sum, s) => sum + (counts[s] ?? 0), 0);
}

/** The filters of the Validation list, kept in the web address. */
export const DRAFT_FILTER_KEYS = ['show', 'check', 'review', 'study', 'updated_from', 'updated_to', 'created_from', 'created_to'] as const;
export const DRAFT_DATE_KEYS = ['updated_from', 'updated_to', 'created_from', 'created_to'] as const;
export type DraftFilterKey = (typeof DRAFT_FILTER_KEYS)[number];

/** The search the list sends for what the person chose. A choice that does not fit the tab is left out. */
export function draftQueryOf(o: {
  tab: ValidationFilter; filters: Partial<Record<DraftFilterKey, string>>; search: string;
  page: number; pageSize: number; sort: SortEntry<DraftSort>;
}): DraftQuery {
  const f = o.filters;
  const inTab = TAB_STATES[o.tab];
  const check = DraftValidation.safeParse(f.check);
  const review = ReviewState.safeParse(f.review);
  const q = o.search.trim();
  return {
    validation: check.success && (!inTab.length || inTab.includes(check.data)) ? [check.data] : inTab,
    ...(review.success ? { review: [review.data] } : {}),
    ...(f.study ? { study_id: f.study } : {}),
    ...(q ? { q } : {}),
    ...(f.updated_from ? { updated_from: f.updated_from } : {}),
    ...(f.updated_to ? { updated_to: f.updated_to } : {}),
    ...(f.created_from ? { created_from: f.created_from } : {}),
    ...(f.created_to ? { created_to: f.created_to } : {}),
    sort: o.sort.sortKey,
    direction: o.sort.direction === 'ascending' ? 'asc' : 'desc',
    page: o.page,
    page_size: o.pageSize,
  };
}
