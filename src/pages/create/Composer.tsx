import { SIMULATION_BUILD } from '@/config/env';
import { z } from 'zod';
import { ChannelLabel } from '@/components/ui/PlatformLogo';
import { Heading, Text } from '@astryxdesign/core/Text';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { HStack, VStack, StackItem } from '@astryxdesign/core/Layout';
import { Grid } from '@astryxdesign/core/Grid';
import { useEffect, useRef, useState, type ReactNode, type ReactElement } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth, useSession } from '@/auth/AuthProvider';
import type { StudySnapshot } from '@/api/session';
import { CAPTION_MAX, PROMPT_MAX, type DraftSetup, type FieldErrors, type GenerationEligibility, type Versioned } from '@/api/creatives';
import { isApiError } from '@/api/errors';
import { http } from '@/api/http';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardFoot, CardHead } from '@/components/ui/Card';
import { Select, Textarea } from '@/components/ui/Form';
import { Alert, TwoColumn } from '@/components/ui/Misc';
import { useToast } from '@/components/ui/Toast';
import { UnsavedChangesPrompt } from '@/components/UnsavedChangesPrompt';
import { imageAltForBrief } from '@/components/media/imageAlt';
import { charCount, fmtDateTime } from '@/lib/utils';
import {
  ConflictDialog, formatKey, formatLabel, languageLabel, PostPreview, ReadinessCard,
  RequiredWording, SaveStatus, Step, StudyFacts,
} from './parts';
import { useDraftEditor } from './useDraftEditor';
import { FindingsToFix, VersionHistory } from './revisions';
import { GenerationStep } from './Generation';
import { useGenerationModels } from './ModelChoice';
import { useInDevelopment } from '@/pages/shared/ui';
import { PostCost } from '@/pages/usage/PostCost';
import { useDraftChecks, useGeneration } from './useDraftChecks';
import { useStartValidation } from '@/pages/validation/useValidation';
import { useStartChecks } from '@/pages/validation/useChecks';
import { checksPath, lastCheckSet } from '@/pages/validation/knownRuns';

/** A rewrite the results page hands to the editor (NRC-7 suggestions), for one field of one version. */
export interface HandedSuggestion { field: 'prompt' | 'caption'; text: string; version: number }

/** The Generation row: only what the server says about this exact version. */
function generationView(editing: boolean, e: GenerationEligibility | undefined, notConnected: boolean): { variant: 'neutral' | 'done' | 'waiting'; text: string; note?: string } {
  if (editing) return { variant: 'neutral', text: 'Not yet', note: 'Save your changes, then validate this version.' };
  if (notConnected) return { variant: 'neutral', text: 'Not available yet', note: 'Generation is not connected in this build yet.' };
  if (!e) return { variant: 'neutral', text: 'Checking' };
  return e.eligible ? { variant: 'done', text: 'Allowed', note: e.message } : { variant: 'waiting', text: 'Not yet', note: e.message };
}

/**
 * The brief editor, laid out like the NRC Connect "Create post" studio: four
 * numbered steps beside a live preview. A new brief exists only in the browser
 * until "Create draft"; an existing draft autosaves its brief and caption as
 * new versions. Language and format are chosen once, at creation.
 */
export function Composer({ study, initial, readOnly, readOnlyReason, studyPicker, studyId, studyNote }: {
  /** The study shown in step 1; null while none is chosen. */
  study: StudySnapshot | null;
  initial: Versioned | null;
  readOnly?: boolean;
  readOnlyReason?: string;
  /** New briefs only: the study chooser for step 1, given the message to show on it when no study is chosen. */
  studyPicker?: (error: string | undefined) => ReactNode;
  /** New briefs only: the chosen study ('' = not chosen yet). */
  studyId?: string;
  /** New briefs only: a short note under the study facts, such as that closed studies are not listed. */
  studyNote?: string;
}): ReactElement {
  const { context } = useSession();
  const { mode, can } = useAuth();
  const validation = useStartValidation();
  const { toast } = useToast();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const ed = useDraftEditor({ initial, readOnly });
  const creative = ed.base?.creative;
  const editing = ed.dirty || ed.state.kind === 'saving';
  const gen = useGeneration(creative);
  // Step 4's header: what a running job was started with, else whether this version may be generated.
  const models = useGenerationModels(!useInDevelopment('modelChoice') && !!gen.startedWith);
  const startedModel = gen.startedWith && (models.data?.find((m) => m.model === gen.startedWith?.model)?.label ?? gen.startedWith.model);
  const asset = gen.asset;
  const { checks, eligibility } = useDraftChecks(creative, editing, gen.assetId);
  // One "Validate version" for the brief, caption and image (NRC-7 one click) while it is in development.
  const oneClickInDev = useInDevelopment('oneClickValidation');
  const checksStart = useStartChecks();
  const lastSet = creative ? lastCheckSet(context.tenant.tenant_id, creative.id) : null;

  // "Use this" on the results page hands a suggested rewrite here: it only fills the editor;
  // the user reads it, the draft saves it as a new version, and that version is validated again.
  const location = useLocation();
  const handed = (location.state as { suggestion?: HandedSuggestion } | null)?.suggestion;
  // The same handed suggestion is used once, even when the effect runs twice (React's development check).
  const usedSuggestion = useRef<HandedSuggestion | null>(null);
  useEffect(() => {
    if (!handed || !creative || ed.state.kind === 'readonly' || usedSuggestion.current === handed) return;
    usedSuggestion.current = handed;
    navigate(location.pathname, { replace: true, state: null });
    if (handed.version !== creative.version) {
      toast('The suggestion was not used', 'waiting', `It was made for version ${handed.version}, and the draft is now at version ${creative.version}. Validate again for a new one.`);
      return;
    }
    ed.setField(handed.field, handed.text);
    toast(`Suggested rewrite put in the ${handed.field === 'prompt' ? 'brief' : 'caption'}`, 'done', 'It saves as a new version. Validate that version before generating.');
    // Once, when the draft has loaded with a handed suggestion.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see the line above
  }, [handed, creative?.id]);
  /** Characters the chosen model leaves for the brief; shown in the header once the draft has an image. */
  const [charsLeft, setCharsLeft] = useState<number | null>(null);
  // On phones the header has no room for these, so they go inside the running panel and the header keeps its height.
  const narrow = useMediaQuery('(max-width: 640px)');
  const startedWords = gen.active && gen.startedWith ? `${gen.startedWith.text ? 'With words' : 'No text'} · ${startedModel}` : undefined;
  const imageStepAside = gen.active && gen.startedWith && !narrow
    ? (
      <HStack gap={2} wrap="wrap">
        <Badge>{gen.startedWith.text ? 'With words' : 'No text'}</Badge>
        <Badge>{startedModel}</Badge>
      </HStack>
    )
    : gen.active ? undefined
    : asset.data && charsLeft != null && charsLeft >= 0
      ? <Text type="supporting" color="secondary"><Text type="code" color="primary">{charsLeft}</Text> characters left</Text>
      : creative && !editing && eligibility.data?.eligible ? <Badge variant="done" icon="check">Brief passed validation</Badge> : undefined;

  const firstFormat = context.post_formats[0];
  const [setup, setSetup] = useState<DraftSetup>(() => creative
    ? { language: creative.language, channel: creative.channel, post_format: creative.post_format }
    // The backend always lists at least one language and format; if not, Create draft fails with field errors.
    : { language: context.languages[0] ?? 'en', channel: firstFormat?.channel ?? 'facebook', post_format: firstFormat?.post_format ?? 'feed_image' });
  const format = context.post_formats.find((f) => f.channel === setup.channel && f.post_format === setup.post_format);

  const [createdId, setCreatedId] = useState<string | null>(null);
  const [conflictOpen, setConflictOpen] = useState(true);
  /** "Create draft" was pressed with no study chosen. */
  const [studyMissing, setStudyMissing] = useState(false);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const captionRef = useRef<HTMLTextAreaElement>(null);
  const disabled = ed.state.kind === 'readonly';

  // Move to the draft's own address once it exists (after the render that cleared "unsaved").
  useEffect(() => {
    if (!createdId || !ed.base) return;
    navigate(`/marketing/create/${encodeURIComponent(createdId)}`, { state: { versioned: ed.base } });
    // Once, when the draft is created: later saves change ed.base and must not navigate again.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see the line above
  }, [createdId]);

  // A new conflict opens its dialog. Adjusted during render, not in an effect (no extra render pass).
  const [seenKind, setSeenKind] = useState(ed.state.kind);
  if (seenKind !== ed.state.kind) {
    setSeenKind(ed.state.kind);
    if (ed.state.kind === 'conflict') setConflictOpen(true);
  }

  // Focus the first field the server (or the local check) rejected.
  useEffect(() => {
    if (ed.errors.prompt) promptRef.current?.focus();
    else if (ed.errors.caption) captionRef.current?.focus();
  }, [ed.errors]);

  /** Obvious completeness and limits; the backend stays authoritative. */
  const localErrors = (): FieldErrors => {
    const e: FieldErrors = {};
    if (!ed.text.prompt.trim()) e.prompt = 'Describe the post you want.';
    else if (charCount(ed.text.prompt) > PROMPT_MAX) e.prompt = `Shorten the brief to ${PROMPT_MAX} characters.`;
    if (charCount(ed.text.caption) > CAPTION_MAX) e.caption = `Shorten the caption to ${CAPTION_MAX} characters.`;
    return e;
  };

  const createDraft = async () => {
    if (!studyId) { setStudyMissing(true); return; }
    const e = localErrors();
    if (Object.keys(e).length) { ed.setErrors(e); return; }
    const created = await ed.create(studyId, setup);
    if (created) {
      void qc.invalidateQueries({ queryKey: ['creatives'] });
      setCreatedId(created.creative.id);
    }
  };

  const copyMine = async () => {
    try {
      await navigator.clipboard.writeText(`${ed.text.prompt}\n\n${ed.text.caption}`);
      toast('Your text is copied', 'done');
    } catch {
      toast('Copy did not work in this browser', 'waiting', 'Select the text in the fields and copy it by hand.');
    }
  };

  const simulate = async (path: string, done: string) => {
    await http.post(path, z.unknown());
    toast(done, 'waiting');
  };

  const unsaved = !disabled && (ed.dirty || ed.state.kind === 'saving' || ed.state.kind === 'failed' || ed.state.kind === 'conflict');

  return (
    // The post and the preview/checks scroll separately on wide screens: on a new post the
    // preview stays in view while the form scrolls.
    <TwoColumn mainLabel="Post" sideLabel="Preview and checks">
      <Card>
        {readOnly && <Alert tone="waiting">{readOnlyReason}</Alert>}

        <Step n={1} icon="study" title="Study">
          <VStack gap={3}>
            {studyPicker?.(studyMissing && !studyId ? 'Choose a study.' : undefined)}
            {study ? <StudyFacts study={study} /> : <Text type="body" color="secondary">Choose a study to see its approved facts.</Text>}
            {studyNote && <Text type="supporting" color="secondary">{studyNote}</Text>}
          </VStack>
        </Step>

        <Step n={2} icon="mega" title="Where it goes" hint={creative ? 'Fixed after the draft is created' : undefined}>
          {creative ? (
            <ChannelLabel text={`${formatLabel({ ...setup, aspect_ratio: format?.aspect_ratio })} · ${languageLabel(setup.language)}`} />
          ) : (
            <Grid columns={{ minWidth: 220 }} gap={4}>
              <Select label="Post format" value={formatKey(setup)} error={ed.errors.post_format}
                onChange={(e) => {
                  const f = context.post_formats.find((x) => formatKey(x) === e.target.value);
                  if (f) setSetup((s) => ({ ...s, channel: f.channel, post_format: f.post_format }));
                }}>
                {context.post_formats.map((f) => <option key={formatKey(f)} value={formatKey(f)}>{formatLabel(f)}</option>)}
              </Select>
              <Select label="Language" value={setup.language} error={ed.errors.language}
                onChange={(e) => { const l = context.languages.find((x) => x === e.target.value); if (l) setSetup((s) => ({ ...s, language: l })); }}>
                {context.languages.map((l) => <option key={l} value={l}>{languageLabel(l)}</option>)}
              </Select>
            </Grid>
          )}
        </Step>

        <Step n={3} icon="write" title="Write the post">
          <VStack gap={4}>
            <Textarea ref={promptRef} label="Brief" required rows={5} value={ed.text.prompt} disabled={disabled}
              help="Describe the image and message you want. It is checked against the study facts and rules before anything is generated."
              limit={PROMPT_MAX} error={ed.errors.prompt}
              onChange={(e) => ed.setField('prompt', e.target.value)} />
            <Textarea ref={captionRef} label="Caption" rows={4} value={ed.text.caption} disabled={disabled}
              help="The text posted with the image. Optional until you validate."
              limit={CAPTION_MAX} error={ed.errors.caption}
              onChange={(e) => ed.setField('caption', e.target.value)} />
            {study && <RequiredWording texts={study.facts.required_disclosures} />}
            {creative && !disabled && (
              <FindingsToFix creative={creative} editing={ed.dirty}
                onApply={(field, next) => {
                  ed.setField(field, next);
                  toast(`Suggested wording put in the ${field === 'prompt' ? 'brief' : 'caption'}`, 'done', 'It saves as a new version. Validate that version before generating.');
                }} />
            )}
          </VStack>
        </Step>

        <Step n={4} icon="img" title="Image"
          aside={imageStepAside}>
          {creative
            ? <GenerationStep creative={creative} editing={editing} canGenerate={can('generation:run') && !disabled}
                eligibility={eligibility} job={gen.job} active={gen.active} unsettled={gen.unsettled}
                pollingStopped={gen.pollingStopped} checking={gen.checking} onCheckAgain={gen.checkAgain}
                starting={gen.starting} onGenerate={(choice) => void gen.start(choice)} image={asset.data}
                requestProblem={gen.requestProblem} onChoiceChange={gen.clearRequestProblem}
                canStop={gen.canStop} stopping={gen.stopping} onStop={gen.stop}
                imageCheck={checks.find((c) => c.kind === 'image')} onCharsLeft={setCharsLeft} startedWith={narrow ? startedWords : undefined} />
            : <Text type="body" color="secondary">The image is generated from the brief after the draft is created and the brief passes validation.</Text>}
        </Step>

        {!disabled && (
          <CardFoot>
            <Text type="supporting" color="secondary">
              {creative
                ? <>Version {creative.version} · saved {fmtDateTime(creative.updated_at)} · changes save automatically</>
                : 'Nothing is saved until you create the draft.'}
            </Text>
            <StackItem size="fill">{null}</StackItem>
            {creative
              ? <Button variant="secondary" size="sm" onClick={() => void ed.save()} disabled={!ed.dirty || ed.state.kind === 'saving' || ed.state.kind === 'conflict'}>Save now</Button>
              : <Button variant="primary" loading={ed.state.kind === 'saving'} onClick={() => void createDraft()}>Create draft</Button>}
          </CardFoot>
        )}
      </Card>

      <VStack gap={4}>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Heading level={2}>Preview</Heading>
          <StackItem size="fill">{null}</StackItem>
          <SaveStatus state={ed.state} version={creative?.version} />
        </HStack>
        {/* A save problem is shown here, under the save status, so the fields being typed in do not move. */}
        {ed.state.kind === 'failed' && (
          <Alert tone="blocked" title={ed.state.message}
            action={creative && ed.state.retryable ? <Button variant="secondary" size="sm" icon="refresh" onClick={() => void ed.save()}>Try again</Button> : undefined}>
            Your text is still here.{ed.state.requestId && <> Reference <Text type="code">{ed.state.requestId}</Text>.</>}
          </Alert>
        )}
        {ed.state.kind === 'conflict' && !conflictOpen && (
          <Alert tone="blocked" title="Someone saved a newer version"
            action={<Button variant="secondary" size="sm" onClick={() => setConflictOpen(true)}>Resolve</Button>}>
            Autosave is paused until you choose which text to keep.
          </Alert>
        )}
        <PostPreview tenantName={context.tenant.name} caption={ed.text.caption} format={format}
          image={gen.assetId ? { assetId: gen.assetId, alt: imageAltForBrief(creative?.current_prompt) } : undefined} />
        {creative && (
          <Button variant="secondary" block href={`/marketing/create/${encodeURIComponent(creative.id)}/preview`}
            onClick={(e) => { if (ed.dirty) { e.preventDefault(); toast('Save your changes first', 'waiting', 'The final preview shows saved versions only.'); } }}>
            Open final preview
          </Button>
        )}
        {creative && (
          <ReadinessCard creative={creative} editing={editing} checks={checks}
            generation={generationView(editing, eligibility.data, isApiError(eligibility.error) && eligibility.error.kind === 'not_implemented')}
            actions={can('validation:run') && !disabled && ed.state.kind === 'saved' ? {
              brief: { onClick: () => void validation.start(creative, 'brief'), busy: validation.startingKind === 'brief' },
              text: { onClick: () => void validation.start(creative, 'text'), busy: validation.startingKind === 'text', disabled: !creative.caption?.trim() },
              image: { onClick: () => void validation.start(creative, 'image', gen.assetId), busy: validation.startingKind === 'image', disabled: !gen.assetId },
            } : {}}
            oneClick={oneClickInDev ? undefined : {
              onClick: () => void checksStart.start(creative, gen.assetId),
              busy: checksStart.starting,
              disabled: !(can('validation:run') && !disabled && ed.state.kind === 'saved'),
              given: ['brief', ...(creative.caption?.trim() ? ['text' as const] : []), ...(gen.assetId ? ['image' as const] : [])],
              resultsHref: lastSet?.version === creative.version ? checksPath(creative.id, lastSet) : undefined,
            }} />
        )}
        {creative && (
          <VersionHistory creative={creative} current={ed.text} readOnly={disabled || ed.state.kind === 'conflict'}
            onRestore={(v) => {
              ed.setField('prompt', v.current_prompt);
              ed.setField('caption', v.caption ?? '');
              toast(`Version ${v.version} text is in the editor`, 'done', 'It saves as a new version; nothing earlier is changed.');
              // After the dialog has closed and returned focus to its trigger.
              requestAnimationFrame(() => promptRef.current?.focus());
            }} />
        )}
        {creative && <PostCost creativeId={creative.id} />}
        {SIMULATION_BUILD && mode === 'simulation' && creative && !disabled && (
          <Card>
            <CardHead title="Simulation tools" icon="warn" />
            <CardBody>
              <Button variant="ghost" size="sm" onClick={() => void simulate(`/__sim/creatives/${creative.id}/concurrent-edit`, 'A colleague saved a newer version')}>Someone else saves a newer version</Button>
              <Button variant="ghost" size="sm" onClick={() => void simulate('/__sim/fail-next-save', 'The next save will fail')}>Make the next save fail</Button>
            </CardBody>
          </Card>
        )}
      </VStack>

      {ed.state.kind === 'conflict' && (
        <ConflictDialog open={conflictOpen} server={ed.state.server} mine={ed.text}
          onClose={() => setConflictOpen(false)}
          onUseTheirs={ed.takeServerVersion}
          onSaveMine={ed.saveMineOnTop}
          onCopyMine={() => void copyMine()} />
      )}

      <UnsavedChangesPrompt when={unsaved}
        message={creative ? 'Your latest changes are not saved yet. If you leave now they are lost.' : 'This brief is not saved. Create the draft first, or your text is lost.'} />
    </TwoColumn>
  );
}
