import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { KIND_WORD } from './parts';
import { AiSuggestion } from './AiSuggestion';
import { useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { VStack } from '@astryxdesign/core/Layout';
import { Text } from '@/components/ui/Text';
import { useAuth, useSession } from '@/auth/AuthProvider';
import { creativesApi, textOf, type Creative } from '@/api/creatives';
import { isApiError } from '@/api/errors';
import { suggestionsFor, type TextKind, type TextSetRead } from '@/api/textSets';
import { isInProgress, isTerminal, type RunKind, type ValidationRun } from '@/api/validations';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Alert, EmptyState, PageHeader, SkeletonRows } from '@/components/ui/Misc';
import { needsIrb } from '@/pages/shared/irb';
import { useInDevelopment } from '@/pages/shared/ui';
import { useToast } from '@/components/ui/Toast';
import { readyForImage, tabOrder, withChosen, type TextResult } from './checksFlow';
import { rememberedMedia } from '@/lib/draftMedia';
import { useStartChecks, useTextSet } from './useChecks';
import { CheckCards, LiveLine, VerdictLine, type CheckCard } from './ResultParts';
import { verdictSummary } from './resultWords';
import { useValidationRun } from './useValidation';
import { checkedTextOf, RunBody } from './ValidationPage';
import { useT } from '@/context/LanguageContext';

/**
 * /marketing/validation/:creativeId/checks/:textId/:imageId? (NRC-7 one click):
 * the brief, caption and image checks of one version on one page, one tab
 * each, in the order a post is written; a part the version does not have gets
 * no card (15 Dec 2026), never a pass. The tab in view is kept in
 * the address, so a reload keeps it.
 *
 * Fixing happens here, one part after another (3 Dec 2026): "Use this" picks a
 * suggestion, "Save and validate" saves the picks as a new version and checks
 * it, and once every text part has passed, "Go back and generate image" leads
 * to the draft, where the image is made and validated in turn.
 */

const KINDS: readonly RunKind[] = ['brief', 'image_text', 'text', 'image', 'video'];
const TAB_LABEL: Record<RunKind, string> = { brief: 'Brief', image_text: 'Text on the image', text: 'Caption', image: 'Image', video: 'Video' };
const NOT_GIVEN: Record<RunKind, { title: string; text: string }> = {
  brief: { title: 'No brief was given', text: 'This version has no brief, so there was nothing to check.' },
  image_text: { title: 'No text on the image', text: 'This version has no words on the image (No text), so there was nothing to check.' },
  text: { title: 'No caption was given', text: 'This version has no caption, so there was nothing to check. Add one on the draft and validate again to check it.' },
  image: { title: 'No image was checked', text: 'This version had no image when it was validated. Generate one on the draft, then validate again to check it.' },
  video: { title: 'No video was checked', text: 'This version had no video when it was validated. Generate one on the draft, then validate again to check it.' },
};

type TabState =
  | { kind: 'loading' }
  | { kind: 'not-given' }
  | { kind: 'run'; run: ValidationRun };

const isKind = (v: string | null): v is RunKind => !!v && (KINDS as readonly string[]).includes(v);

export function ChecksWorkspace(): ReactElement {
  const t = useT();
  const { creativeId = '', textId = null, imageId = null } = useParams();
  const [params, setParams] = useSearchParams();
  const { context } = useSession();
  const { can } = useAuth();
  const irbOn = !useInDevelopment('needsIrb');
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

  const stateOf = (k: RunKind): TabState => {
    if (k === 'image' || k === 'video') {
      // The media run is an image or a video (15 Dec 2026): the run says which; while it loads, the draft's choice does.
      const media = imageRun.data?.input_kind ?? (rememberedMedia(creativeId) === 'video' ? 'video' : 'image');
      if (!imageId || media !== k) return { kind: 'not-given' };
      return imageRun.data ? { kind: 'run', run: imageRun.data } : { kind: 'loading' };
    }
    if (!set.data) return { kind: 'loading' };
    const run = set.data.fields.find((f) => f.input_kind === k);
    if (run) return { kind: 'run', run };
    // NRC-57: a finished set with no run for this part never had it (a draft with no text on the
    // image), so it is "Not given", not "Loading" forever.
    return set.data.not_provided.includes(k) || isTerminal(set.data.state) ? { kind: 'not-given' } : { kind: 'loading' };
  };
  const states = Object.fromEntries(KINDS.map((k) => [k, stateOf(k)])) as Record<RunKind, TabState>;
  const order = tabOrder(Object.fromEntries(KINDS.map((k) => [k, states[k].kind === 'not-given'])) as Record<RunKind, boolean>);
  // A part this version does not have gets no card at all (Praneeth, 15 Dec 2026), only the parts sent for validation.
  const shown = order.filter((k) => states[k].kind !== 'not-given');
  const asked = params.get('tab');
  const tab: RunKind = isKind(asked) && shown.includes(asked) ? asked : shown[0] ?? order[0];
  const choose = (k: RunKind) => setParams((p) => { p.set('tab', k); return p; }, { replace: true });

  // Validate again from here when the draft moved on, or when a check could not finish.
  const again = useStartChecks();
  const study = creative && context.studies.find((s) => s.study_id === creative.study_id);
  const canValidate = can('validation:run') && study?.recruitment_status === 'recruiting';
  const stale = !!set.data && !!creative && (!set.data.is_current || set.data.creative_version !== creative.version);
  const runs = [...(set.data?.fields ?? []), ...(imageRun.data ? [imageRun.data] : [])];
  const didNotFinish = allDone && runs.some((r) => r.state === 'FAILED' || r.state === 'CANCELLED');
  // The image of this version goes along; an image checked for an older version does not.
  const imageOfVersion = creative?.asset_id ?? (stale ? null : imageRun.data?.asset_id ?? null);
  const staleRun = (r: ValidationRun) => !!creative && (!r.is_current || r.creative_version !== creative.version);

  // Suggestions picked on this page, per text part; nothing is saved until "Save and validate".
  const { toast } = useToast();
  const [chosen, setChosen] = useState<Partial<Record<TextKind, { text: string; what: string }>>>({});
  const [saving, setSaving] = useState(false);
  const [chosenFor, setChosenFor] = useState(textId);
  if (chosenFor !== textId) { setChosenFor(textId); setChosen({}); }
  const saveAndValidate = async () => {
    if (!creative || !draft.data || saving) return;
    const texts = Object.fromEntries(Object.entries(chosen).map(([k, c]) => [k, c.text])) as Partial<Record<TextKind, string>>;
    setSaving(true);
    try {
      const saved = await creativesApi.update(creative.id, draft.data.etag, withChosen(textOf(creative), texts), !!creative.image_text);
      await again.start(saved.creative, saved.creative.asset_id ?? null, tab);
    } catch (e) {
      if (!isApiError(e)) throw e;
      toast(t('The suggestion was not saved'), 'blocked',
        e.kind === 'conflict' ? t('The draft changed somewhere else. Reload the page and choose again.') : e.message);
    } finally {
      setSaving(false);
    }
  };
  const validateChosen = (
    <Button variant="primary" size="sm" icon="shield" loading={saving || again.starting} onClick={() => void saveAndValidate()}>Save and validate</Button>
  );

  // Every text part has passed and there is no image yet: the next step is the image, on the draft.
  const textResults = Object.fromEntries((['brief', 'text', 'image_text'] as const)
    .filter((k) => states[k].kind !== 'not-given')
    .map((k): [TextKind, TextResult] => {
      const s = states[k];
      return [k, s.kind === 'run' ? { outcome: s.run.outcome, current: !staleRun(s.run) } : { outcome: null, current: false }];
    })) as Partial<Record<TextKind, TextResult>>;
  const nextIsImage = !!creative && allDone && readyForImage(textResults, !!imageId || !!creative.asset_id);

  const crumbs = [{ label: t('Posts'), to: '/marketing/validation' }, { label: t('Results') }];
  const draftLink = `/marketing/create/${encodeURIComponent(creativeId)}`;
  const header = (description?: string, status?: ReactNode) => (
    <PageHeader title="Validation results" crumbs={crumbs} description={description} status={status}
      actions={(
        <>
          <Button variant="secondary" href={draftLink}>Back to the draft</Button>
          {/* The draft's own choice of Image or Video (lib/draftMedia, 15 Dec 2026): a video draft goes back to generate its video. */}
          {nextIsImage && (creative && rememberedMedia(creative.id) === 'video'
            ? <Button variant="primary" icon="video" href={draftLink}>Go back and generate video</Button>
            : <Button variant="primary" icon="img" href={draftLink}>Go back and generate image</Button>)}
          {creative && canValidate && (stale || didNotFinish) && (
            <Button variant="primary" icon="shield" data-tour="revalidate" loading={again.starting} onClick={() => void again.start(creative, imageOfVersion)}>
              {t('Validate version {n}', { n: creative.version })}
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
            <Alert tone="blocked" title={t('The results could not be loaded')}
              action={<Button variant="secondary" size="sm" icon="refresh" onClick={() => { void set.refetch(); void draft.refetch(); }}>Try again</Button>}>
              {isApiError(failed) ? failed.message : t('Try again in a moment.')}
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

  return (
    <VStack gap={6}>
      {header(
        inView ? undefined : version ? t('Version {n}: every check of this version, together.', { n: version }) : undefined,
        inView ? <VerdictLine run={inView} stale={staleRun(inView)} irb={irbOn && needsIrb(inView.irb_flag)} />
          // Nothing is known about the check in view yet: say so in the same moving text a running check uses.
          : current.kind === 'loading' ? <Text type="large"><span className="live-text">{t('Loading the checks…')}</span></Text> : undefined,
      )}
      <VisuallyHidden><span role="status" aria-live="polite">{allDone ? t('Validation finished') : t('Validation is running')}</span></VisuallyHidden>

      <VStack gap={2}>
        <CheckCards cards={shown.map((k) => cardOf(k, states[k], staleRun))} value={tab} onChoose={choose} />
        {/* A slim moving line while any check is still going. */}
        {!allDone && <LiveLine label="Validation is running" />}
      </VStack>

      {current.kind === 'not-given' && (
        <Card><EmptyState icon="info" title={NOT_GIVEN[tab].title} description={NOT_GIVEN[tab].text} /></Card>
      )}
      {current.kind === 'loading' && (
        <Card><SkeletonRows rows={5} /><VisuallyHidden><span role="status">{t('Loading the {what} results', { what: t(TAB_LABEL[tab]).toLowerCase() })}</span></VisuallyHidden></Card>
      )}
      {current.kind === 'run' && creative && (
        <VStack gap={6} key={tab}>
          {tab !== 'image' && tab !== 'video' && set.data && (
            <SuggestionCard set={set.data} kind={tab} run={current.run} creative={creative} canEdit={can('creative:write')}
              chosen={chosen[tab] ?? null} validate={validateChosen}
              onChoose={(c) => setChosen((all) => ({ ...all, [tab]: c }))}
              onClear={() => setChosen((all) => { const next = { ...all }; delete next[tab]; return next; })} />
          )}
          <RunBody run={current.run} creative={creative} canValidate={canValidate} oneScroll />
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
function cardOf(kind: RunKind, state: TabState, isStale: (r: ValidationRun) => boolean): CheckCard {
  const label = TAB_LABEL[kind];
  if (state.kind === 'loading') return { kind, label, mark: 'loading', word: 'Loading' };
  if (state.kind === 'not-given') return { kind, label, mark: 'not-given', word: 'Not given' };
  const r = state.run;
  if (r.state === 'QUEUED') return { kind, label, mark: 'queued', word: 'Queued' };
  const verdict = verdictSummary(r, isStale(r));
  return verdict ? { kind, label, mark: verdict.tone, word: verdict.short } : { kind, label, mark: 'checking', word: 'Checking…' };
}

/**
 * The suggested rewrite of one field (NRC-7), in the AI suggestion card of the prototype. "Use this"
 * and "Apply words" only pick the text; it is saved and validated when the user clicks "Save and
 * validate" (the backend's rule: never applied by itself). Labelled when the stand-in model made it.
 */
function SuggestionCard({ set, kind, run, creative, canEdit, chosen, onChoose, onClear, validate }: {
  set: TextSetRead; kind: TextKind; run: ValidationRun; creative: Creative; canEdit: boolean;
  chosen: { text: string; what: string } | null;
  onChoose: (c: { text: string; what: string }) => void;
  onClear: () => void;
  validate: ReactNode;
}): ReactElement | null {
  const t = useT();
  const { context } = useSession();
  const s = suggestionsFor(set, kind);
  // The text this run checked (the same cache entry as the results below).
  // eslint-disable-next-line @tanstack/query/exhaustive-deps -- a version's text never changes
  const checked = useQuery({
    queryKey: ['creative-version-text', context.tenant.tenant_id, creative.id, run.creative_version],
    queryFn: ({ signal }) => creativesApi.versionText(creative, run.creative_version, signal),
    staleTime: Infinity,
  });
  const sameVersion = set.creative_version === creative.version;
  const suggestionsGoing = set.suggestions.state === 'QUEUED' || set.suggestions.state === 'RUNNING';
  return (
    <AiSuggestion
        badge={s.length > 0 && set.suggestions.is_simulated ? <Badge variant="waiting">Simulated suggestion</Badge> : undefined}
        label={TAB_LABEL[kind]} noun={KIND_WORD[kind]} version={run.creative_version}
        text={checked.data ? checkedTextOf(checked.data, kind) : null}
        checking={isInProgress(run.state) || suggestionsGoing}
        outcome={run.outcome} items={s}
        canUse={canEdit && sameVersion}
        useBlockedTip={sameVersion ? undefined : t('Made for version {n}; the draft is now at version {now}.', { n: set.creative_version, now: creative.version })}
        chosen={chosen} onClear={onClear} validate={validate}
        onUse={(text, what) => onChoose({ text, what })} />
  );
}
