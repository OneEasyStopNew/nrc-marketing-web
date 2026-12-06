import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useSession } from '@/auth/AuthProvider';
import { adAccountsApi, type MetaAdsConnectionRead, type SocialSetPage, type SocialSetAdAccountRead } from '@/api/adAccounts';

/** Every key starts with the tenant id, so another organisation's ad account is never shown. */
const useTenant = (): string => useSession().context.tenant.tenant_id;

export const adAccountKey = (tenant: string, setId: string): unknown[] => ['ads', tenant, 'ad-account', setId];

/** The social sets an ad account can be connected to (administrators see every set). */
export function useAdSocialSets(enabled = true): UseQueryResult<SocialSetPage> {
  const t = useTenant();
  return useQuery({ queryKey: ['ads', t, 'social-sets'], queryFn: ({ signal }) => adAccountsApi.socialSets(signal), enabled, staleTime: 60_000 });
}

/** The ad account of one social set. A 404 means the set has none, so it is not retried. */
export function useSetAdAccount(setId: string, enabled = true): UseQueryResult<SocialSetAdAccountRead> {
  const t = useTenant();
  return useQuery({ queryKey: adAccountKey(t, setId), queryFn: ({ signal }) => adAccountsApi.get(setId, signal), enabled: enabled && !!setId, retry: false });
}

/** What an ads login offers once the administrator is back from Meta. Not retried: a closed login stays closed. */
export function useAdsConnection(connectionId: string | null | undefined, enabled = true): UseQueryResult<MetaAdsConnectionRead> {
  const t = useTenant();
  return useQuery({
    queryKey: ['ads', t, 'ads-connection', connectionId],
    queryFn: ({ signal }) => adAccountsApi.connection(connectionId!, signal),
    enabled: enabled && !!connectionId, retry: false,
  });
}
