import { keepPreviousData, useMutation, useQuery, useQueryClient, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query';
import { useSession } from '@/auth/AuthProvider';
import {
  adsApi, type AdAccount, type CampaignDetail, type CampaignPage, type CampaignQuery, type EligiblePage, type EligibleQuery, type SitePreset,
} from '@/api/ads';

/** Every key starts with the tenant id, so another organisation's ads are never shown. */
const useTenant = (): string => useSession().context.tenant.tenant_id;

export function useAdAccount(enabled = true): UseQueryResult<AdAccount> {
  const t = useTenant();
  return useQuery({ queryKey: ['ads', t, 'account'], queryFn: ({ signal }) => adsApi.account(signal), enabled, staleTime: 30_000 });
}

export function useSitePresets(enabled = true): UseQueryResult<SitePreset[]> {
  const t = useTenant();
  return useQuery({ queryKey: ['ads', t, 'site-presets'], queryFn: ({ signal }) => adsApi.sitePresets(signal), enabled, staleTime: 5 * 60_000 });
}

export function useCampaigns(q: CampaignQuery, enabled = true): UseQueryResult<CampaignPage> {
  const t = useTenant();
  return useQuery({
    queryKey: ['ads', t, 'campaigns', q],
    queryFn: ({ signal }) => adsApi.campaigns(q, signal),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useCampaign(id: string, enabled = true): UseQueryResult<CampaignDetail> {
  const t = useTenant();
  return useQuery({ queryKey: ['ads', t, 'campaign', id], queryFn: ({ signal }) => adsApi.campaign(id, signal), enabled });
}

export function useEligiblePosts(q: EligibleQuery, enabled = true): UseQueryResult<EligiblePage> {
  const t = useTenant();
  return useQuery({
    queryKey: ['ads', t, 'eligible', q],
    queryFn: ({ signal }) => adsApi.eligiblePosts(q, signal),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** A change to ads; afterwards every ads query of this tenant reloads. */
export function useAdsMutation<A extends unknown[], R>(fn: (...args: A) => Promise<R>): UseMutationResult<R, Error, A> {
  const t = useTenant();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: A) => fn(...args),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['ads', t] }),
  });
}
