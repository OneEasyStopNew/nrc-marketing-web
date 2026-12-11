import { keepPreviousData, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useSession } from '@/auth/AuthProvider';
import { usageApi, type Allocation, type AttemptFilter, type AttemptPage, type Balance, type BillingAlert, type PriceList } from '@/api/usage';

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

/** Billing alerts (API #122): open ones first, then the last 50 cleared. */
export function useBillingAlerts(enabled = true): UseQueryResult<BillingAlert[]> {
  const t = useTenant();
  return useQuery({ queryKey: ['usage', t, 'alerts'], queryFn: ({ signal }) => usageApi.alerts(signal), enabled, staleTime: 60_000 });
}

/** The monthly allocation (API #122), read when an administrator opens its form. */
export function useAllocation(enabled = true): UseQueryResult<Allocation> {
  const t = useTenant();
  return useQuery({ queryKey: ['usage', t, 'allocation'], queryFn: ({ signal }) => usageApi.allocation(signal), enabled, staleTime: 0 });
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
