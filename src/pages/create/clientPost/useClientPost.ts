import { useRef, useState } from 'react';
import { useQueries, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useSession } from '@/auth/AuthProvider';
import {
  clientCreativesApi, newClientKey,
  type ClientReport, type ClientVersion, type CorrectionPage, type RegenerationEstimate, type VersionedCreative,
} from '@/api/clientCreatives';
import { isApiError } from '@/api/errors';
import { useToast } from '@/components/ui/Toast';
import { useT } from '@/context/LanguageContext';
import { pollDelay } from '@/pages/validation/useValidation';

/** Every query of one post shares this prefix, so a change refreshes them all. */
export const postKey = (tenantId: string, postId: string) => ['client-creative', tenantId, postId] as const;

/** The post with its ETag. */
export function useClientPost(postId: string): UseQueryResult<VersionedCreative> {
  const { context } = useSession();
  return useQuery({
    queryKey: postKey(context.tenant.tenant_id, postId),
    queryFn: ({ signal }) => clientCreativesApi.get(postId, signal),
    staleTime: 0,
  });
}

const isRunning = (r: ClientReport): boolean => r.state === 'QUEUED' || r.state === 'RUNNING' || r.state === 'WAITING_PROVIDER';

/**
 * The full report the post's summary points at. While a part is still running it asks the
 * backend to collect it (refresh), with backoff, until the report settles.
 */
export function useReport(postId: string, reportId: string | null): UseQueryResult<ClientReport> {
  const { context } = useSession();
  return useQuery({
    queryKey: [...postKey(context.tenant.tenant_id, postId), 'report', reportId],
    queryFn: async ({ signal }) => {
      const r = await clientCreativesApi.report(postId, reportId ?? '', signal);
      return isRunning(r) ? clientCreativesApi.refreshReport(postId, r.report_id) : r;
    },
    enabled: !!reportId,
    refetchInterval: (q) => (q.state.data && isRunning(q.state.data) && !q.state.error ? pollDelay(q.state.dataUpdateCount) : false),
    staleTime: 0,
  });
}

/** How many versions the history shows at first, and adds per "Show older". */
export const VERSIONS_STEP = 10;

/**
 * The newest `shown` versions, newest first. The API has no list of versions, but they are
 * numbered 1…current with no gaps, so each is read by its number. Versions never change.
 */
export function useVersions(postId: string, current: number, shown: number): { versions: ClientVersion[]; loading: boolean; failed: boolean } {
  const { context } = useSession();
  const numbers = Array.from({ length: Math.min(shown, current) }, (_, i) => current - i);
  const results = useQueries({
    queries: numbers.map((n) => ({
      queryKey: [...postKey(context.tenant.tenant_id, postId), 'version', n],
      queryFn: ({ signal }: { signal: AbortSignal }) => clientCreativesApi.version(postId, n, signal),
      staleTime: Infinity,
    })),
  });
  return {
    versions: results.flatMap((r) => (r.data ? [r.data] : [])),
    loading: results.some((r) => r.isPending),
    failed: results.some((r) => r.isError),
  };
}

/** Correction proposals for the current version; `available` is false until NRC-11 is wired. */
export function useProposals(postId: string, version: number): UseQueryResult<CorrectionPage> {
  const { context } = useSession();
  return useQuery({
    queryKey: [...postKey(context.tenant.tenant_id, postId), 'proposals', version],
    queryFn: ({ signal }) => clientCreativesApi.proposals(postId, { version }, signal),
  });
}

/** The most a paid regeneration may cost; read only when someone opens that step. */
export function useEstimate(postId: string, enabled: boolean): UseQueryResult<RegenerationEstimate> {
  const { context } = useSession();
  return useQuery({
    queryKey: [...postKey(context.tenant.tenant_id, postId), 'estimate'],
    queryFn: ({ signal }) => clientCreativesApi.estimate(postId, signal),
    enabled,
    staleTime: 0,
  });
}

/**
 * Checks the current version. A retry of the same version reuses its key, so a double click or a
 * lost answer makes one report. Never generates anything.
 */
export function useStartCheck(postId: string): { start: (version: number) => Promise<boolean>; starting: boolean } {
  const { context } = useSession();
  const qc = useQueryClient();
  const t = useT();
  const { toast } = useToast();
  const [starting, setStarting] = useState(false);
  const pending = useRef<{ version: number; key: string } | null>(null);

  const start = async (version: number) => {
    if (pending.current?.version !== version) pending.current = { version, key: newClientKey('report') };
    setStarting(true);
    try {
      await clientCreativesApi.startReport(postId, version, pending.current.key);
      pending.current = null;
      await qc.invalidateQueries({ queryKey: postKey(context.tenant.tenant_id, postId) });
      return true;
    } catch (e) {
      if (!isApiError(e)) throw e;
      if (e.code === 'VERSION_CONFLICT') {
        toast(t('The post changed'), 'waiting', t('The latest version is loaded. Check that one.'));
        void qc.invalidateQueries({ queryKey: postKey(context.tenant.tenant_id, postId) });
      } else if (e.kind === 'forbidden') toast(t('Your role cannot run checks here'), 'blocked');
      else toast(t('The check could not start'), 'blocked', e.retryable ? t('Try again in a moment.') : e.message);
      if (!e.retryable) pending.current = null;
      return false;
    } finally {
      setStarting(false);
    }
  };
  return { start, starting };
}
