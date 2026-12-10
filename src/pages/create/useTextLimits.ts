import { useQuery } from '@tanstack/react-query';
import { useSession } from '@/auth/AuthProvider';
import { capabilitiesApi, textLimitsOf, type DraftTextLimits } from '@/api/capabilities';

/** The Create post text limits from GET /capabilities; the built-in ones while it loads or if it fails. */
export function useTextLimits(): DraftTextLimits {
  const { context } = useSession();
  const caps = useQuery({
    queryKey: ['capabilities', context.tenant.tenant_id],
    queryFn: ({ signal }) => capabilitiesApi.get(signal),
    staleTime: 60 * 60 * 1000,
  });
  return textLimitsOf(caps.data?.text_limits);
}
