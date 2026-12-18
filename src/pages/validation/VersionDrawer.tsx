import type { ReactElement } from 'react';
import { useQuery } from '@tanstack/react-query';
import { creativesApi } from '@/api/creatives';
import { isApiError } from '@/api/errors';
import { ruleLookup, useActivePolicy } from '@/api/policy';
import { isInProgress } from '@/api/validations';
import type { DraftSummary } from '@/api/workspace';
import { useAuth, useSession } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { Drawer } from '@/components/ui/Overlay';
import { useT } from '@/context/LanguageContext';
import { useNow } from '@/lib/useNow';
import { ValidationBadge } from '@/pages/shared/ui';
import { DraftCheckBody, type DraftCheck } from './DraftCheck';
import { knownRuns } from './knownRuns';
import { useStartValidation, useValidationRun } from './useValidation';

/**
 * The side panel of one version of a post, opened from its row under the Posts list: that version's
 * newest check with its findings, and the ways on at the bottom (the full results, the version
 * itself, and a new check for the current version).
 */
export function VersionDrawer({ draft, version, historyUnavailable = false, onClose }: {
  draft: DraftSummary; version: number;
  /** This older version's checks are not sent by the API, so "no check" is not known to be true. */
  historyUnavailable?: boolean;
  onClose: () => void;
}): ReactElement {
  const t = useT();
  const now = useNow();
  const { context } = useSession();
  const { can } = useAuth();
  const tenantId = context.tenant.tenant_id;
  const current = version === draft.version;
  const creativeQuery = useQuery({
    queryKey: ['creative-for-validation', tenantId, draft.id],
    queryFn: ({ signal }) => creativesApi.get(draft.id, signal),
    staleTime: 30_000,
  });
  const creative = creativeQuery.data?.creative;
  // The newest check of this version; a check just started here may not be listed yet, so the current version also looks at the runs this browser started.
  const at = (iso: string | null): number => (iso ? Date.parse(iso) : Infinity);
  const listed = [...(creative?.validation_runs ?? [])].filter((r) => r.creative_version === version).sort((a, b) => at(b.evaluated_at) - at(a.evaluated_at));
  const runId = creative ? listed[0]?.validation_run_id ?? (current ? knownRuns(tenantId, creative.id)[0]?.id : undefined) : undefined;
  const runQuery = useValidationRun(runId);
  const r = runQuery.data;
  const textKind = !r || r.input_kind === 'image' || r.input_kind === 'video' ? null : r.input_kind;

  // The exact text the run checked. A version's text never changes, so the version number identifies it.
  // eslint-disable-next-line @tanstack/query/exhaustive-deps -- `creative` is only the way to read that version
  const textQuery = useQuery({
    queryKey: ['creative-version-text', tenantId, draft.id, r?.creative_version],
    queryFn: ({ signal }) => creativesApi.versionText(creative!, r!.creative_version, signal),
    enabled: !!creative && !!r && textKind != null,
    staleTime: Infinity,
  });
  const policy = useActivePolicy();
  const { start, starting } = useStartValidation();

  const failure = creativeQuery.error ?? runQuery.error;
  const text = textQuery.data;
  const check: DraftCheck = failure
    ? { kind: 'failed', message: isApiError(failure) ? failure.message : 'Try again in a moment.' }
    : !creative ? { kind: 'loading' }
      : !runId ? (historyUnavailable ? { kind: 'unavailable' } : { kind: 'none' })
        : !r || (textKind != null && textQuery.isPending) ? { kind: 'loading' }
          : {
              kind: 'ready', run: r, stale: !r.is_current || !current,
              text: textKind == null || !text ? null : textKind === 'text' ? text.caption : textKind === 'image_text' ? text.imageText : text.prompt,
            };

  const study = creative && context.studies.find((s) => s.study_id === creative.study_id);
  const canValidate = current && can('validation:run') && study?.recruitment_status === 'recruiting';
  const running = !!r && isInProgress(r.state);
  const draftId = encodeURIComponent(draft.id);

  return (
    <Drawer open onClose={onClose} title={t('Version {n}', { n: version })} badge={current ? <ValidationBadge value={draft.validation} /> : undefined} width={480}
      footer={(
        <>
          {runId && <Button variant="ghost" href={`/marketing/validation/${draftId}/${encodeURIComponent(runId)}`}>Open full results</Button>}
          <Button variant="secondary" href={current ? `/marketing/create/${draftId}` : `/marketing/create/${draftId}/versions/${version}`}>{current ? 'Edit brief' : 'Open this version'}</Button>
          {canValidate && creative && !running && (
            <Button variant="primary" loading={starting} onClick={() => void start(creative, r?.input_kind ?? 'brief', r?.asset_id)}>
              {runId ? 'Check again' : 'Check now'}
            </Button>
          )}
        </>
      )}>
      <DraftCheckBody draft={{ ...draft, version }} check={check} now={now} ruleOf={ruleLookup(policy.data)}
        onRetry={() => { void creativeQuery.refetch(); void runQuery.refetch(); }} />
    </Drawer>
  );
}
