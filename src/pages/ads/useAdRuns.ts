import { useMutation, useQuery, useQueryClient, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query';
import { useSession } from '@/auth/AuthProvider';
import {
  adControlsApi, adRunsApi, adSpendApi, studyAdSettingsApi,
  type AdCampaignPage, type AdControls, type AdPage, type AdRun, type AdRunPage, type AdRunQuery, type AdSpendSummary,
  type AdRunResults, type SpendPageQuery, type SpendWindow, type StudyAdSettings,
} from '@/api/adRuns';
import type { AdRunEventList } from '@/api/schemas.gen';
import { stillSettling } from './adRunRules';

/** Every key starts with the tenant id, so another organisation's ads are never shown. */
const useTenant = (): string => useSession().context.tenant.tenant_id;

/** Ads mode and the emergency stop. Loaded on every ads screen. */
export function useAdControls(): UseQueryResult<AdControls> {
  const t = useTenant();
  return useQuery({ queryKey: ['ads', t, 'controls'], queryFn: ({ signal }) => adControlsApi.get(signal), staleTime: 15_000 });
}

export function useAdRuns(q: AdRunQuery, enabled = true): UseQueryResult<AdRunPage> {
  const t = useTenant();
  return useQuery({ queryKey: ['ads', t, 'runs', q], queryFn: ({ signal }) => adRunsApi.list(q, signal), placeholderData: (prev) => prev, enabled });
}

/**
 * One run. While Meta has not settled a change (stillSettling: CREATING, a pending operation, or an
 * unconfirmed pause) it is read again every 10 seconds, so the page shows the outcome without a reload.
 */
export function useAdRun(id: string): UseQueryResult<AdRun> {
  const t = useTenant();
  return useQuery({
    queryKey: ['ads', t, 'run', id], queryFn: ({ signal }) => adRunsApi.get(id, signal),
    refetchInterval: (q) => (q.state.data && stillSettling(q.state.data) ? 10_000 : false),
  });
}

export function useAdRunEvents(id: string): UseQueryResult<AdRunEventList> {
  const t = useTenant();
  return useQuery({ queryKey: ['ads', t, 'run', id, 'events'], queryFn: ({ signal }) => adRunsApi.events(id, signal) });
}

/** What the run's ad brought in (NRC-63, PR #86). A 404 (an API before #86) is not retried. */
export function useAdRunResults(id: string): UseQueryResult<AdRunResults> {
  const t = useTenant();
  return useQuery({ queryKey: ['ads', t, 'run', id, 'results'], queryFn: ({ signal }) => adRunsApi.results(id, signal), retry: false });
}

/** A study's IRB number and monthly cap. A 404 means none are set yet, so it is not retried. */
export function useStudyAdSettings(studyId: string | null | undefined): UseQueryResult<StudyAdSettings> {
  const t = useTenant();
  return useQuery({
    queryKey: ['ads', t, 'study-settings', studyId], queryFn: ({ signal }) => studyAdSettingsApi.get(studyId!, signal),
    enabled: !!studyId, retry: false,
  });
}

export function useAdSpend(setId: string, w: SpendWindow, enabled = true): UseQueryResult<AdSpendSummary> {
  const t = useTenant();
  return useQuery({
    queryKey: ['ads', t, 'spend', setId, w], queryFn: ({ signal }) => adSpendApi.summary(setId, w, signal),
    enabled: enabled && !!setId, retry: false, placeholderData: (prev) => prev,
  });
}

export function useAdCampaigns(setId: string, q: SpendPageQuery, enabled = true): UseQueryResult<AdCampaignPage> {
  const t = useTenant();
  return useQuery({
    queryKey: ['ads', t, 'campaigns', setId, q], queryFn: ({ signal }) => adSpendApi.campaigns(setId, q, signal),
    enabled: enabled && !!setId, retry: false, placeholderData: (prev) => prev,
  });
}

export function useCampaignAds(setId: string, campaignId: string, q: SpendPageQuery): UseQueryResult<AdPage> {
  const t = useTenant();
  return useQuery({ queryKey: ['ads', t, 'campaign-ads', setId, campaignId, q], queryFn: ({ signal }) => adSpendApi.ads(setId, campaignId, q, signal) });
}

/** A change to ads; afterwards every ads query of this tenant reloads. */
export function useAdsMutation<A extends unknown[], R>(fn: (...args: A) => Promise<R>): UseMutationResult<R, Error, A> {
  const t = useTenant();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: A) => fn(...args),
    onSettled: () => void qc.invalidateQueries({ queryKey: ['ads', t] }),
  });
}
