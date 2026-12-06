import type { DraftPage, DraftQuery, DraftSummary } from '@/api/workspace';
import { searchList, within } from './listSearch';

/**
 * POST /creatives/search in the test API: filters, sorts and cuts the drafts
 * the way the backend is asked to (docs/contracts/workspace.md).
 */
export function searchDraftRows(rows: readonly DraftSummary[], query: DraftQuery): DraftPage {
  return searchList(rows, query, {
    id: (d) => d.id,
    text: (d) => `${d.prompt_preview} ${d.study_title} ${d.created_by}`,
    keep: (d) => (!query.review?.length || query.review.includes(d.review))
      && (!query.study_id || d.study_id === query.study_id)
      && (!query.created_by || d.created_by === query.created_by)
      && within(d.updated_at, query.updated_from, query.updated_to)
      && within(d.created_at, query.created_from, query.created_to),
    group: { of: (d) => d.validation, show: query.validation },
    sortValue: (d, key) => d[key] as string | undefined,
  });
}
