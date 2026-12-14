import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useSession } from '@/auth/AuthProvider';
import { workspaceApi, type ActivityItem, type ActivityPage, type ActivityQuery, type ApprovalPage, type ApprovalQuery, type PinnedPublication, type Publication, type PublicationPage, type PublicationQuery, type DraftPage, type DraftQuery, type Member, type SocialAccount, type SocialSet } from '@/api/workspace';

/**
 * Data for the workspace sections and dashboards. Every key starts with the
 * tenant id, so switching organisation never shows another tenant's rows.
 */
const useTenant = (): string => useSession().context.tenant.tenant_id;

/**
 * One page of the drafts search. Under the drafts key, so anything that
 * refreshes the drafts refreshes it too. While the next page loads, the
 * current one stays on screen instead of a blank table.
 */
export const useDraftSearch = (query: DraftQuery, enabled = true): UseQueryResult<DraftPage> => {
  const t = useTenant();
  return useQuery({
    queryKey: ['ws', t, 'drafts', 'search', query],
    queryFn: ({ signal }) => workspaceApi.searchDrafts(query, signal),
    placeholderData: keepPreviousData,
    enabled,
  });
};
/**
 * The drafts last changed inside each span of days (YYYY-MM-DD, both ends included), one small
 * search a span, read for its counts per check result. The search has no answer per week or day,
 * so this asks once per span.
 */
export const useDraftSpans = (query: Omit<DraftQuery, 'updated_from' | 'updated_to'>, spans: { from: string; to: string }[]): UseQueryResult<DraftPage>[] => {
  const t = useTenant();
  return useQueries({
    queries: spans.map((d) => {
      const q: DraftQuery = { ...query, updated_from: d.from, updated_to: d.to, page: 1, page_size: 10 };
      return { queryKey: ['ws', t, 'drafts', 'search', q], queryFn: ({ signal }: { signal: AbortSignal }) => workspaceApi.searchDrafts(q, signal) };
    }),
  });
};
/** Recent activity, searched and one page at a time (POST /activity/search). */
export const useActivitySearch = (query: ActivityQuery, enabled = true): UseQueryResult<ActivityPage> => {
  const t = useTenant();
  return useQuery({ queryKey: ['ws', t, 'activity', 'search', query], queryFn: ({ signal }) => workspaceApi.searchActivity(query, signal), enabled, placeholderData: (prev) => prev });
};
export const useActivity = (enabled = true): UseQueryResult<ActivityItem[]> => {
  const t = useTenant();
  return useQuery({ queryKey: ['ws', t, 'activity'], queryFn: ({ signal }) => workspaceApi.activity(signal), enabled });
};
/** One page of the review queue, under the approvals key so a decision refreshes it. */
export const useApprovalSearch = (query: ApprovalQuery): UseQueryResult<ApprovalPage> => {
  const t = useTenant();
  return useQuery({
    queryKey: ['ws', t, 'approvals', 'search', query],
    queryFn: ({ signal }) => workspaceApi.searchApprovals(query, signal),
    placeholderData: keepPreviousData,
  });
};
/** One page of publications, under the publications key so scheduling or cancelling refreshes it. */
/** At most this many pages of 50 for one month or week of the calendar (500 posts). */
export const CALENDAR_MAX_PAGES = 10;
/** The calendar reads the largest page the API allows. */
const CALENDAR_PAGE = 50;

/**
 * Every post of the days the calendar shows (3 Dec 2026), read 50 at a time (the largest page), at most
 * CALENDAR_MAX_PAGES pages. The day counts (by_day) come from the first page and are always
 * whole, so a day past the cap still says how many posts it has.
 */
export const useCalendarPublications = (query: Omit<PublicationQuery, 'page' | 'page_size'>): UseQueryResult<{ items: Publication[]; by_day: Record<string, number> }> => {
  const t = useTenant();
  return useQuery({
    queryKey: ['ws', t, 'publications', 'calendar', query],
    queryFn: async ({ signal }) => {
      const first = await workspaceApi.searchPublications({ ...query, page: 1, page_size: CALENDAR_PAGE }, signal);
      const items = [...first.items];
      const pages = Math.min(CALENDAR_MAX_PAGES, Math.ceil(first.total / CALENDAR_PAGE));
      for (let page = 2; page <= pages; page++) items.push(...(await workspaceApi.searchPublications({ ...query, page, page_size: CALENDAR_PAGE }, signal)).items);
      return { items, by_day: first.by_day };
    },
    placeholderData: keepPreviousData,
  });
};

export const usePublicationSearch =(query: PublicationQuery, enabled = true): UseQueryResult<PublicationPage> => {
  const t = useTenant();
  return useQuery({
    queryKey: ['ws', t, 'publications', 'search', query],
    queryFn: ({ signal }) => workspaceApi.searchPublications(query, signal),
    placeholderData: keepPreviousData,
    enabled,
  });
};
export const useAccounts = (enabled = true): UseQueryResult<SocialAccount[]> => {
  const t = useTenant();
  return useQuery({ queryKey: ['ws', t, 'accounts'], queryFn: ({ signal }) => workspaceApi.accounts(signal), enabled });
};
export const useSocialSets = (enabled = true): UseQueryResult<SocialSet[]> => {
  const t = useTenant();
  return useQuery({ queryKey: ['ws', t, 'social-sets'], queryFn: ({ signal }) => workspaceApi.socialSets(signal), enabled });
};
export const useMembers = (enabled = true): UseQueryResult<Member[]> => {
  const t = useTenant();
  return useQuery({ queryKey: ['ws', t, 'members'], queryFn: ({ signal }) => workspaceApi.members(signal), enabled });
};

/**
 * The version a person acts on in a move or cancel dialog: read once when the dialog opens and
 * then held. It is kept outside the publications key, so a list refresh never swaps it for a newer
 * version while the dialog is open, and it is dropped when the dialog closes.
 */
export const usePinnedPublication = (publicationId: string): UseQueryResult<PinnedPublication> => {
  const t = useTenant();
  return useQuery({
    queryKey: ['ws', t, 'pinned-publication', publicationId],
    queryFn: ({ signal }) => workspaceApi.pinPublication(publicationId, signal),
    staleTime: Infinity, gcTime: 0, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
};

/** Reloads the publication lists and calendar, as after a change the API refused because the post moved on. */
export function useRefreshPublications(): () => void {
  const t = useTenant();
  const qc = useQueryClient();
  return useCallback(() => { void qc.invalidateQueries({ queryKey: ['ws', t, 'publications'] }); }, [qc, t]);
}

/** A write that refreshes the listed collections (and the activity feed) when it succeeds. */
export function useWorkspaceMutation<A extends unknown[], R>(fn: (...args: A) => Promise<R>, refresh: string[]): UseMutationResult<R, Error, A> {
  const t = useTenant();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: A) => fn(...args),
    onSuccess: () => {
      for (const k of [...refresh, 'activity']) void qc.invalidateQueries({ queryKey: ['ws', t, k] });
    },
  });
}
