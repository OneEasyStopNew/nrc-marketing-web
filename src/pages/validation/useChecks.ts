import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useSession } from '@/auth/AuthProvider';
import type { Creative } from '@/api/creatives';
import { isApiError } from '@/api/errors';
import { newTextSetKey, textSetsApi, type TextSetRead } from '@/api/textSets';
import { isTerminal, newValidationKey, validationsApi, type RunKind } from '@/api/validations';
import { useToast } from '@/components/ui/Toast';
import { useT } from '@/context/LanguageContext';
import { checksPath, rememberCheckSet, rememberRun } from './knownRuns';
import { startFailure } from './startFailure';
import { pollDelay } from './useValidation';

/** One-click text validation, polled until it finishes. The id lives in the URL, so a reload picks it up again. */
export function useTextSet(id: string | null | undefined): UseQueryResult<TextSetRead> {
  const { context } = useSession();
  return useQuery({
    queryKey: ['text-set', context.tenant.tenant_id, id],
    // enabled guarantees id is set when this runs.
    queryFn: ({ signal }) => textSetsApi.get(id!, signal),
    enabled: !!id,
    refetchInterval: (q) => {
      const set = q.state.data;
      if (!set || q.state.error || isTerminal(set.state)) return false;
      return pollDelay(q.state.dataUpdateCount);
    },
    retry: (count, e) => !(isApiError(e) && !e.retryable) && count < 2,
    staleTime: 0,
  });
}

export interface StartChecks {
  /** Checks the brief and caption of the saved version, and its image when there is one, then opens the results (on `tab` when given). */
  /** `media`: what assetId is, an image (the default) or a generated video (15 Dec 2026). */
  start: (creative: Creative, assetId: string | null, tab?: RunKind, media?: 'image' | 'video') => Promise<void>;
  starting: boolean;
}

/**
 * The one "Validate version" action (NRC-7). The text set and the image run
 * each keep one Idempotency-Key while the same request is retried, so a lost
 * answer never starts a second check. A second click while the same version is
 * still being checked gets the same runs back from the API.
 */
export function useStartChecks(): StartChecks {
  const navigate = useNavigate();
  const { toast } = useToast();
  const t = useT();
  const { context } = useSession();
  const tenantId = context.tenant.tenant_id;
  const [starting, setStarting] = useState(false);
  // Set synchronously, so a second click in the same frame is ignored before React re-renders.
  const inFlight = useRef(false);
  const textKey = useRef<{ body: string; key: string } | null>(null);
  const imageKey = useRef<{ body: string; key: string } | null>(null);

  const keyFor = (ref: typeof textKey, body: string, make: () => string) => {
    if (ref.current?.body !== body) ref.current = { body, key: make() };
    return ref.current.key;
  };

  const start = async (creative: Creative, assetId: string | null, tab?: RunKind, media: 'image' | 'video' = 'image') => {
    if (inFlight.current) return;
    inFlight.current = true;
    setStarting(true);
    try {
      const textBody = { creative_id: creative.id, creative_version: creative.version };
      let accepted;
      try {
        accepted = await textSetsApi.start(textBody, keyFor(textKey, JSON.stringify(textBody), newTextSetKey));
        textKey.current = null;
      } catch (e) {
        if (!isApiError(e)) throw e;
        const failure = startFailure(e);
        toast(t(failure.title), failure.tone, failure.detail && t(failure.detail));
        if (!e.retryable) textKey.current = null;
        return;
      }
      for (const f of accepted.fields) {
        rememberRun(tenantId, creative.id, { id: f.validation_run_id, kind: f.input_kind, version: creative.version, asset_id: null });
      }

      // The image is checked by its own request; the text results open even if it cannot start.
      let imageRunId: string | null = null;
      if (assetId) {
        const imageBody = { creative_id: creative.id, creative_version: creative.version, input_kind: media, asset_id: assetId };
        try {
          imageRunId = (await validationsApi.start(imageBody, keyFor(imageKey, JSON.stringify(imageBody), newValidationKey))).validation_run_id;
          imageKey.current = null;
          if (media === 'image') rememberRun(tenantId, creative.id, { id: imageRunId, kind: 'image', version: creative.version, asset_id: assetId });
        } catch (e) {
          if (!isApiError(e)) throw e;
          const failure = startFailure(e);
          const reason = t(failure.title);
          toast(t('The {media} check did not start: {reason}', { media: t(media), reason: `${reason.charAt(0).toLowerCase()}${reason.slice(1)}` }), failure.tone, failure.detail && t(failure.detail));
          if (!e.retryable) imageKey.current = null;
        }
      }

      const ref = { text: accepted.text_set_id, image: imageRunId, version: creative.version };
      rememberCheckSet(tenantId, creative.id, ref);
      void navigate(`${checksPath(creative.id, ref)}${tab ? `?tab=${tab}` : ''}`);
    } finally {
      inFlight.current = false;
      setStarting(false);
    }
  };

  return { start, starting };
}
