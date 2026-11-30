import type { Creative } from '@/api/creatives';
import type { DraftSummary } from '@/api/workspace';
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

/** Everything that is not a pass still needs someone: a fix, a decision, a first check or a wait. */
const NEEDS_ATTENTION = new Set<DraftSummary['validation']>(['FAIL', 'NEEDS_REVIEW', 'STALE', 'NOT_RUN', 'RUNNING']);

const inTab = (d: DraftSummary, filter: ValidationFilter): boolean =>
  filter === 'all' || (filter === 'passed' ? d.validation === 'PASS' : NEEDS_ATTENTION.has(d.validation));

/** The drafts a tab shows, narrowed by a search of the brief, the study name and the person who made it. */
export function draftsFor(all: DraftSummary[], filter: ValidationFilter, search: string): DraftSummary[] {
  const q = search.trim().toLowerCase();
  return all.filter((d) => inTab(d, filter)
    && (!q || `${d.prompt_preview} ${d.study_title} ${d.created_by}`.toLowerCase().includes(q)));
}
