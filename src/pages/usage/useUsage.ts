import { keepPreviousData, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useSession } from '@/auth/AuthProvider';
import { usageApi, type AttemptFilter, type AttemptPage, type Balance, type PriceList } from '@/api/usage';

/** Every key starts with the tenant id, so another organisation's usage is never shown. */
const useTenant = (): string => useSession().context.tenant.tenant_id;

export function useBalance(enabled = true): UseQueryResult<Balance> {
  const t = useTenant();
  return useQuery({ queryKey: ['usage', t, 'balance'], queryFn: ({ signal }) => usageApi.balance(signal), enabled, staleTime: 30_000 });
}

export function usePrices(enabled = true): UseQueryResult<PriceList> {
  const t = useTenant();
  return useQuery({ queryKey: ['usage', t, 'prices'], queryFn: ({ signal }) => usageApi.prices(signal), enabled, staleTime: 5 * 60_000 });
}

/**
 * One page of attempts for a filter, from `cursor` (null: the newest). The
 * totals cover the whole filtered range. While the next page loads, this one
 * stays on screen.
 */
export function useAttemptPage(filter: Omit<AttemptFilter, 'cursor'>, cursor: string | null, enabled = true): UseQueryResult<AttemptPage> {
  const t = useTenant();
  return useQuery({
    queryKey: ['usage', t, 'attempts', filter, cursor ?? 'newest'],
    queryFn: ({ signal }) => usageApi.attempts({ ...filter, cursor }, signal),
    placeholderData: keepPreviousData,
    enabled,
  });
}
