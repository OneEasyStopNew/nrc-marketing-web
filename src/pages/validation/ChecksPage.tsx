import { useEffect, type ReactElement, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { useAuth, useSession } from '@/auth/AuthProvider';
import { creativesApi, type Creative } from '@/api/creatives';
import { isApiError } from '@/api/errors';
import { suggestionFor, type TextKind, type TextSetRead } from '@/api/textSets';
import { isTerminal, type ValidationInputKind, type ValidationRun } from '@/api/validations';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHead } from '@/components/ui/Card';
import { Alert, EmptyState, PageHeader, SkeletonRows } from '@/components/ui/Misc';
import type { HandedSuggestion } from '@/pages/create/Composer';
import { useStartChecks, useTextSet } from './useChecks';
import { CheckCards, LiveLine, VerdictLine, type CheckCard } from './ResultParts';
import { verdictSummary } from './resultWords';
import { useValidationRun } from './useValidation';
import { RunBody } from './ValidationPage';

/**
 * /marketing/validation/:creativeId/checks/:textId/:imageId? (NRC-7 one click):
 * the brief, caption and image checks of one version on one page, one tab
 * each. A part the version does not have is a dimmed "not given" tab, never a
 * pass. The tab in view is kept in the address, so a reload keeps it.
 */

const KINDS: readonly ValidationInputKind[] = ['brief', 'text', 'image'];
const TAB_LABEL: Record<ValidationInputKind, string> = { brief: 'Brief', text: 'Caption', image: 'Image' };
const NOT_GIVEN: Record<ValidationInputKind, { title: string; text: string }> = {
  brief: { title: 'No brief was given', text: 'This version has no brief, so there was nothing to check.' },
  text: { title: 'No caption was given', text: 'This version has no caption, so there was nothing to check. Add one on the draft and validate again to check it.' },
  image: { title: 'No image was checked', text: 'This version had no image when it was validated. Generate one on the draft, then validate again to check it.' },
};

type TabState =
  | { kind: 'loading' }
  | { kind: 'not-given' }
  | { kind: 'run'; run: ValidationRun };

const isKind = (v: string | null): v is ValidationInputKind => !!v && (KINDS as readonly string[]).includes(v);

export function ChecksWorkspace(): ReactElement {
  const { creativeId = '', textId = null, imageId = null } = useParams();
  const [params, setParams] = useSearchParams();
  const { context } = useSession();
  const { can } = useAuth();
  const set = useTextSet(textId);
  const imageRun = useValidationRun(imageId);
  // The same cache entry as one run's page: never a copy taken while a run was still going.
  const draft = useQuery({
    queryKey: ['creative-for-validation', context.tenant.tenant_id, creativeId],
    queryFn: ({ signal }) => creativesApi.get(creativeId, signal),
    staleTime: 0,
  });
  const creative = draft.data?.creative;

  // Everything finished changes the draft's readiness: refresh it once.
  const textDone = !!set.data && isTerminal(set.data.state);
  const imageDone = !imageId || (!!imageRun.data && isTerminal(imageRun.data.state));
  const allDone = textDone && imageDone;
  useEffect(() => { if (allDone) void draft.refetch(); }, [allDone]); // eslint-disable-line react-hooks/exhaustive-deps

  const stateOf = (k: ValidationInputKind): TabState => {
    if (k === 'image') {
      if (!imageId) return { kind: 'not-given' };
      return imageRun.data ? { kind: 'run', run: imageRun.data } : { kind: 'loading' };
    }
    if (!set.data) return { kind: 'loading' };
    const run = set.data.fields.find((f) => f.input_kind === k);
    if (run) return { kind: 'run', run };
    return set.data.not_provided.includes(k) ? { kind: 'not-given' } : { kind: 'loading' };
  };
  const states = Object.fromEntries(KINDS.map((k) => [k, stateOf(k)])) as Record<ValidationInputKind, TabState>;
  const asked = params.get('tab');
  const tab: ValidationInputKind = isKind(asked) ? asked : KINDS.find((k) => states[k].kind !== 'not-given') ?? 'brief';
  const choose = (k: ValidationInputKind) => setParams((p) => { p.set('tab', k); return p; }, { replace: true });

  // Validate again from here when the draft moved on, or when a check could not finish.
  const again = useStartChecks();
  const study = creative && context.studies.find((s) => s.study_id === creative.study_id);
  const canValidate = can('validation:run') && study?.recruitment_status === 'recruiting';
  const stale = !!set.data && !!creative && (!set.data.is_current || set.data.creative_version !== creative.version);
  const runs = [...(set.data?.fields ?? []), ...(imageRun.data ? [imageRun.data] : [])];
  const didNotFinish = allDone && runs.some((r) => r.state === 'FAILED' || r.state === 'CANCELLED');
  // The image of this version goes along; an image checked for an older version does not.
  const imageOfVersion = creative?.asset_id ?? (stale ? null : imageRun.data?.asset_id ?? null);

  const crumbs = [{ label: 'Validation', to: '/marketing/validation' }, { label: 'Results' }];
  const draftLink = `/marketing/create/${encodeURIComponent(creativeId)}`;
  const header = (description?: string, status?: ReactNode) => (
    <PageHeader title="Validation results" crumbs={crumbs} description={description} status={status}
      actions={(
        <>
          <Button variant="secondary" href={draftLink}>Back to the draft</Button>
          {creative && canValidate && (stale || didNotFinish) && (
            <Button variant="primary" icon="shield" loading={again.starting} onClick={() => void again.start(creative, imageOfVersion)}>
              Validate version {creative.version}
            </Button>
          )}
        </>
      )} />
  );

  const failed = set.error ?? draft.error;
  if (!textId || failed) {
    const notFound = !textId || (isApiError(failed) && (failed.kind === 'not_found' || failed.kind === 'forbidden'));
    return (
      <VStack gap={6}>
        {header()}
        <Card>
          {notFound ? (
            <EmptyState icon="search" title="Validation not found" description="It does not exist, or it is not available to you in this organisation." />
          ) : (
            <Alert tone="blocked" title="The results could not be loaded"
              action={<Button variant="secondary" size="sm" icon="refresh" onClick={() => { void set.refetch(); void draft.refetch(); }}>Try again</Button>}>
              {isApiError(failed) ? failed.message : 'Try again in a moment.'}
            </Alert>
          )}
        </Card>
      </VStack>
    );
  }

  // The tabs show as soon as the checks are known; a tab's results wait for the draft as well.
  const version = set.data?.creative_version ?? creative?.version;
  const current = states[tab].kind === 'run' && !creative ? { kind: 'loading' as const } : states[tab];

  // The result of the check in view goes under the title; a check that has no run says what the page holds instead.
  const inView = current.kind === 'run' ? current.run : null;
  const staleRun = (r: ValidationRun) => !!creative && (!r.is_current || r.creative_version !== creative.version);

  return (
    <VStack gap={6}>
      {header(
        inView ? undefined : version ? `Version ${version}: the brief, caption and image checks, together.` : undefined,
        inView ? <VerdictLine run={inView} stale={staleRun(inView)} />
          // Nothing is known about the check in view yet: say so in the same moving text a running check uses.
          : current.kind === 'loading' ? <Text type="large"><span className="live-text">Loading the checks…</span></Text> : undefined,
      )}
      <VisuallyHidden><span role="status" aria-live="polite">{allDone ? 'Validation finished' : 'Validation is running'}</span></VisuallyHidden>

      <VStack gap={2}>
        <CheckCards cards={KINDS.map((k) => cardOf(k, states[k], staleRun))} value={tab} onChoose={choose} />
        {/* A slim moving line while any check is still going. */}
        {!allDone && <LiveLine label="Validation is running" />}
      </VStack>

      {current.kind === 'not-given' && (
        <Card><EmptyState icon="info" title={NOT_GIVEN[tab].title} description={NOT_GIVEN[tab].text} /></Card>
      )}
      {current.kind === 'loading' && (
        <Card><SkeletonRows rows={5} /><VisuallyHidden><span role="status">Loading the {TAB_LABEL[tab].toLowerCase()} results</span></VisuallyHidden></Card>
      )}
      {current.kind === 'run' && creative && (
        <VStack gap={6} key={tab}>
          {tab !== 'image' && set.data && (
            <SuggestionCard set={set.data} kind={tab} creative={creative} canEdit={can('creative:write')} draftLink={draftLink} />
          )}
          <RunBody run={current.run} creative={creative} canValidate={canValidate} />
        </VStack>
      )}
    </VStack>
  );
}

/**
 * A check's card: where the check is, or how it ended, in a word and a round
 * icon. A part the version does not have is "Not given", never a pass; a run
 * that waits its turn is "Queued", and only a run in progress is "Checking…".
 */
function cardOf(kind: ValidationInputKind, state: TabState, isStale: (r: ValidationRun) => boolean): CheckCard {
  const label = TAB_LABEL[kind];
  if (state.kind === 'loading') return { kind, label, mark: 'loading', word: 'Loading' };
  if (state.kind === 'not-given') return { kind, label, mark: 'not-given', word: 'Not given' };
  const r = state.run;
  if (r.state === 'QUEUED') return { kind, label, mark: 'queued', word: 'Queued' };
  const verdict = verdictSummary(r, isStale(r));
  return verdict ? { kind, label, mark: verdict.tone, word: verdict.short } : { kind, label, mark: 'checking', word: 'Checking…' };
}

/**
 * The suggested rewrite of one field (NRC-7). "Use this" only puts it in the
 * editor; nothing is saved or validated by it. Shown only when the backend
 * has one ready; labelled when the stand-in model made it.
 */
function SuggestionCard({ set, kind, creative, canEdit, draftLink }: {
  set: TextSetRead; kind: TextKind; creative: Creative; canEdit: boolean; draftLink: string;
}): ReactElement | null {
  const navigate = useNavigate();
  const s = suggestionFor(set, kind);
  if (!s) return null;
  const sameVersion = set.creative_version === creative.version;
  const handed: HandedSuggestion = { field: kind === 'brief' ? 'prompt' : 'caption', text: s.replacement, version: set.creative_version };
  return (
    <Card>
      <CardHead title="Suggested rewrite" icon="wand"
        badge={set.suggestions.is_simulated ? <Badge variant="waiting">Simulated suggestion</Badge> : undefined} />
      <CardBody>
        <Text type="body" wordBreak="break-word">{s.replacement}</Text>
        <Text type="supporting" color="secondary">{s.rationale}</Text>
        {s.rule_ids.length > 0 && <Text type="supporting" color="secondary">Rules: {s.rule_ids.join(', ')}</Text>}
        {canEdit && (
          <VStack gap={2} hAlign="start">
            <Button variant="secondary" icon="edit" disabled={!sameVersion}
              tip={sameVersion ? undefined : `Made for version ${set.creative_version}; the draft is now at version ${creative.version}.`}
              onClick={() => navigate(draftLink, { state: { suggestion: handed } })}>
              Use this
            </Button>
            <Text type="supporting" color="secondary">
              It goes into the {kind === 'brief' ? 'brief' : 'caption'} on the draft. Read it there; the draft saves it as a new version, which you validate again.
            </Text>
          </VStack>
        )}
      </CardBody>
    </Card>
  );
}
