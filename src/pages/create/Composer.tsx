import { useT } from '@/context/LanguageContext';
import type { Tx } from './tx';
import { reviewHref } from '@/pages/approvals/queueList';
import { z } from 'zod';
import { ChannelLabel } from '@/components/ui/PlatformLogo';
import { Heading, Text } from '@/components/ui/Text';
import { Link as AxLink } from '@astryxdesign/core/Link';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { HStack, VStack, StackItem } from '@astryxdesign/core/Layout';
import { Grid } from '@astryxdesign/core/Grid';
import { useEffect, useRef, useState, type ReactNode, type ReactElement } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth, useSession } from '@/auth/AuthProvider';
import type { StudySnapshot } from '@/api/session';
import { type DraftSetup, type FieldErrors, type GenerationEligibility, type Versioned } from '@/api/creatives';
import { isApiError } from '@/api/errors';
import { http } from '@/api/http';
import { Badge } from '@/components/ui/Badge';
import { Tooltip } from '@/components/ui/Tooltip';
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
import { applyAll, applyFix, FIELD_NAME, rangesIn, useTextFindings, type Flag, type FixField } from './flagged';
import { ImageTextQuestion } from './ImageTextQuestion';
import { MediaQuestion, type PostMedia } from './MediaQuestion';
import { rememberMedia, rememberedMedia } from '@/lib/draftMedia';
import { VideoGenerationStep } from './VideoGeneration';
import { TextFlags } from './TextFlags';
import { GenerationStep } from './Generation';
import { modelsFor, useGenerationModels } from './ModelChoice';
import { useTextLimits } from './useTextLimits';
import { useInDevelopment, useSimTools } from '@/pages/shared/ui';
import { PostCost } from '@/pages/usage/PostCost';
import { useDraftChecks, useGeneration } from './useDraftChecks';
import { useStartValidation } from '@/pages/validation/useValidation';
import { useStartChecks } from '@/pages/validation/useChecks';
import { checksPath, lastCheckSet } from '@/pages/validation/knownRuns';
import { TERMS } from '@/config/help';
import { workspaceApi, type ApprovalRequest } from '@/api/workspace';
import { useQuery } from '@tanstack/react-query';
import type { ReviewView } from './parts';
import { jobProgress } from '@/api/jobs';
import { SavingPanel } from './Loading';
import { panelCards, panelStage, textPassed, type PanelCard } from './panelStage';

/** A rewrite the results page hands to the editor (NRC-7 suggestions), for one field of one version. */
export interface HandedSuggestion { field: FixField; text: string; version: number }

/**
 * Where the review of this draft stands (NRC-23 reviewer queue, in the simulation): the newest
 * request for the current version. There is no "submit": the version goes to review by itself
 * once every check of it passed (NRC-12's next action REVIEW).
 */
function reviewView(t: Tx, creativeId: string, version: number, editing: boolean, all: ApprovalRequest[] | undefined): ReviewView | undefined {
  if (!all) return undefined;
  const mine = all.filter((a) => a.creative_id === creativeId).sort((x, y) => y.creative_version - x.creative_version);
  const now = editing ? undefined : mine.find((a) => a.creative_version === version);
  const href = now ? reviewHref(now.creative_id) : undefined;
  if (now?.state === 'PENDING') return { word: 'Waiting for review', note: t("Every check passed, so version {n} is in the reviewer's queue.", { n: version }), href };
  if (now?.state === 'APPROVED') return { word: 'Approved', note: t('Version {n} is approved. A publisher schedules it; approval is not publication.', { n: version }), href };
  if (now?.state === 'CHANGES_REQUESTED') return { word: 'Changes requested', quote: true, note: t('The reviewer said: “{reason}” Edit the draft, then validate the new version.', { reason: now.reason ?? t('see the review') }), href };
  if (now?.state === 'REJECTED') return { word: 'Rejected', quote: true, note: t('The reviewer said: “{reason}”', { reason: now.reason ?? t('see the review') }), href };
  const earlier = mine.find((a) => a.creative_version < version);
  return {
    word: 'Draft for review',
    note: earlier
      ? t('Version {n} went to review. This version goes too once all its checks pass.', { n: earlier.creative_version })
      : t('It goes to the reviewer by itself once every check of this version passes.'),
  };
}

/** The Generation row: only what the server says about this exact version. */
function generationView(t: Tx, editing: boolean, e: GenerationEligibility | undefined, notConnected: boolean): { variant: 'neutral' | 'done' | 'waiting'; text: string; note?: string } {
  if (editing) return { variant: 'neutral', text: t('Not yet'), note: t('Save your changes, then validate this version.') };
  if (notConnected) return { variant: 'neutral', text: t('Not available yet'), note: t('Generation is not connected in this build yet.') };
  if (!e) return { variant: 'neutral', text: t('Checking') };
  return e.eligible ? { variant: 'done', text: t('Allowed'), note: e.message } : { variant: 'waiting', text: t('Not yet'), note: e.message };
}

/**
 * The brief editor, laid out like the NRC Connect "Create post" studio: four
 * numbered steps beside a live preview. A new brief exists only in the browser
 * until "Create draft"; an existing draft autosaves its brief and caption as
 * new versions. Language and format are chosen once, at creation.
 */
/** How long the page takes to scroll to the top before the panel opens. */
export const SCROLL_MS = 450;
/** The saving effect plays at least this long, even when the save answers sooner (the prototype's 1.8s). */
export const SAVING_MIN_MS = 1800;

const reducedMotion = (): boolean => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function Composer({ study, initial, readOnly, readOnlyReason, studyPicker, studyId }: {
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
}): ReactElement {
  const t = useT();
  const { context } = useSession();
  const { can } = useAuth();
  const limits = useTextLimits();
  const simTools = useSimTools();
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
  const { checks, eligibility } = useDraftChecks(creative, editing, gen.assetId, gen.videoAssetId);
  // The side panel opens step by step (the "Create post flow" prototype, 3 Dec 2026): the preview
  // only once Generate image is clicked, or when the draft already has an image or a running job.
  const [generateClicked, setGenerateClicked] = useState(false);
  const previewOpen = generateClicked || !!gen.assetId || !!gen.videoAssetId || gen.active || gen.starting;
  // A picture that arrives after a job this page watched is revealed: the glass slides away.
  const [reveal, setReveal] = useState(false);
  const wasGenerating = useRef(false);
  useEffect(() => {
    if (wasGenerating.current && !gen.active && !gen.starting && gen.assetId) setReveal(true);
    wasGenerating.current = gen.active || gen.starting;
  }, [gen.active, gen.starting, gen.assetId]);
  // The panel slides in on the new-post page only; a draft opened by its address shows it in place.
  const [slideIn] = useState(() => initial === null);
  const arrived = useLocation().state as { justCreated?: boolean; media?: PostMedia } | null;
  const justCreated = !!arrived?.justCreated;
  // The words the last brief and caption checks flagged, found again in the text as it is now.
  const textFindings = useTextFindings(creative);
  const flagRanges = (field: FixField) => rangesIn(ed.text[field], textFindings[field].flags)
    .map((r) => ({ start: r.start, end: r.end, severity: r.flag.finding.severity, flag: r.flag }));
  // Fix in place: "Use suggestion" on a marked word, or "Use all suggestions" under the box. Only
  // the exact replacement words the check gave go in (NRC-22); the text saves as a new version.
  const canFix = !!creative && ed.state.kind !== 'readonly';
  const fixOne = (field: FixField) => (flag: Flag) => {
    const next = applyFix(ed.text[field], flag);
    if (next == null) return;
    ed.setField(field, next);
    toast(t('Suggested wording put in the {field}', { field: t(FIELD_NAME[field]) }), 'done', t('It saves as a new version. Validate that version before generating.'));
  };
  const fixAll = (field: FixField) => () => {
    const all = applyAll(ed.text[field], textFindings[field].flags);
    if (!all.used.length) return;
    ed.setField(field, all.text);
    toast(t('{n} suggestions put in the {field}', { n: all.used.length, field: t(FIELD_NAME[field]) }), 'done', t('It saves as a new version. Validate that version before generating.'));
  };
  const fixProps = (field: FixField) => (canFix ? { onUse: fixOne(field), onUseAll: fixAll(field) } : {});
  // One "Validate version" for the brief, caption and image (NRC-7 one click) while it is in development.
  const oneClickInDev = useInDevelopment('oneClickValidation');
  const videoChecks = !useInDevelopment('videoValidation');
  // Image or Video (step 3, NRC-10). A video job of this version, or a version whose file is already
  // a generated clip (a draft opened again, or in another tab), brings the page back on Video.
  const videoOn = !useInDevelopment('videoGeneration');
  // Image by default. The choice stays with the draft (Praneeth, 15 Dec 2026: Video went back to Image
  // after Create draft, and after Validate and coming back): it travels to the draft's own address
  // when the draft is created, and is remembered for the draft on this device (lib/draftMedia).
  const [media, setMedia] = useState<PostMedia>(() => arrived?.media ?? (creative ? rememberedMedia(creative.id) : undefined) ?? 'image');
  useEffect(() => { if (creative) rememberMedia(creative.id, media); }, [creative?.id, media]); // eslint-disable-line react-hooks/exhaustive-deps -- the id is what matters
  const videoJob = gen.job?.kind === 'video_generation';
  const hasVideo = videoJob || !!gen.videoAssetId;
  const [seenVideo, setSeenVideo] = useState(false);
  if (hasVideo !== seenVideo) {
    setSeenVideo(hasVideo);
    if (hasVideo) setMedia('video');
  }
  const isVideo = videoOn && media === 'video';
  const checksStart = useStartChecks();
  const lastSet = creative ? lastCheckSet(context.tenant.tenant_id, creative.id) : null;
  // The reviewer queue (simulation only until the backend lists drafts ready for review): asked
  // again every few seconds, so the status changes when the checks finish or a reviewer decides.
  const reviewOn = !useInDevelopment('reviewQueue');
  const reviews = useQuery({
    queryKey: ['ws', context.tenant.tenant_id, 'approvals'],
    queryFn: ({ signal }) => workspaceApi.approvals(signal),
    enabled: reviewOn && !!creative,
    refetchInterval: 4000,
  });

  // The words on the image (the Create post design): saved with each version and checked with the
  // brief and caption. Simulation only until the backend saves and checks them (inDevelopment.ts).
  const wordsOn = !useInDevelopment('imageTextValidation');
  const wordModels = useGenerationModels(wordsOn);
  const canHaveWords = !wordModels.data || modelsFor(true, wordModels.data).length > 0;
  const [wantsWords, setWantsWords] = useState(() => !!initial?.creative.image_text);
  const withWords = wordsOn && !isVideo && (wantsWords || ed.text.imageText.trim() !== '');
  const imageTextRef = useRef<HTMLTextAreaElement>(null);
  /** What keeps the words from being validated: too long, or "With words" with none written. */
  const wordsProblem = !withWords ? undefined
    : charCount(ed.text.imageText) > limits.imageText ? t('Shorten the text on the image to {n} characters.', { n: limits.imageText })
      : !ed.text.imageText.trim() ? t('Write the words for the image, or choose No text.') : undefined;

  // "Use this" on the results page hands a suggested rewrite here: it only fills the editor;
  // the user reads it, the draft saves it as a new version, and that version is validated again.
  const location = useLocation();
  const handed = (location.state as { suggestion?: HandedSuggestion } | null)?.suggestion;
  // The same handed suggestion is used once, even when the effect runs twice (React's development check).
  const usedSuggestion = useRef<HandedSuggestion | null>(null);
  useEffect(() => {
    if (!handed || !creative || ed.state.kind === 'readonly' || usedSuggestion.current === handed) return;
    usedSuggestion.current = handed;
    void navigate(location.pathname, { replace: true, state: null });
    if (handed.version !== creative.version) {
      toast(t('The suggestion was not used'), 'waiting', t('It was made for version {a}, and the draft is now at version {b}. Validate again for a new one.', { a: handed.version, b: creative.version }));
      return;
    }
    ed.setField(handed.field, handed.text);
    toast(t('Suggested rewrite put in the {field}', { field: t(FIELD_NAME[handed.field]) }), 'done', t('It saves as a new version. Validate that version before generating.'));
    // Once, when the draft has loaded with a handed suggestion.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see the line above
  }, [handed, creative?.id]);
  /** Characters the chosen model leaves for the brief; shown in the header once the draft has an image. */
  const [charsLeft, setCharsLeft] = useState<number | null>(null);
  // On phones the header has no room for these, so they go inside the running panel and the header keeps its height.
  const narrow = useMediaQuery('(max-width: 640px)');
  const startedWords = gen.active && gen.startedWith ? `${t(gen.startedWith.text ? 'With words' : 'No text')} · ${startedModel}` : undefined;
  /** The Image step says which words it draws, from the saved version, with a way back to change them. */
  const wordsLine = wordsOn && creative && !gen.active ? (
    <HStack gap={1} vAlign="center" wrap="wrap">
      <Text type="supporting" color="secondary">{creative.image_text ? t('With words: “{text}”', { text: creative.image_text }) : t('No text')}</Text>
      <Text type="supporting" color="secondary">·</Text>
      <AxLink size="sm" onClick={() => {
        // Focus scrolls the question into view: the words box when it is open, else the chosen answer.
        if (imageTextRef.current) imageTextRef.current.focus();
        else document.querySelector<HTMLElement>(`[role="radiogroup"][aria-label="${t('Will the image show text?')}"] [aria-checked="true"]`)?.focus();
      }}>
        {t('Change')}
      </AxLink>
      {/* Once the draft has an image the model row is compact, so the count it leaves sits here. */}
      {asset.data && charsLeft != null && charsLeft >= 0 && (
        <Text type="supporting" color="secondary">· <Text type="code" color="primary">{charsLeft}</Text> {t('characters left')}</Text>
      )}
    </HStack>
  ) : undefined;
  const imageStepAside = wordsLine ?? (gen.active && gen.startedWith && !narrow
    ? (
      <HStack gap={2} wrap="wrap">
        <Badge>{t(gen.startedWith.text ? 'With words' : 'No text')}</Badge>
        <Badge>{startedModel}</Badge>
      </HStack>
    )
    : gen.active ? undefined
    : asset.data && charsLeft != null && charsLeft >= 0
      ? <Text type="supporting" color="secondary"><Text type="code" color="primary">{charsLeft}</Text> {t('characters left')}</Text>
      : creative && !editing && eligibility.data?.eligible ? <Badge variant="done" icon="check">{t('Brief passed validation')}</Badge> : undefined);

  const firstFormat = context.post_formats[0];
  const [setup, setSetup] = useState<DraftSetup>(() => creative
    ? { language: creative.language, channel: creative.channel, post_format: creative.post_format }
    // The backend always lists at least one language and format; if not, Create draft fails with field errors.
    : { language: context.languages[0] ?? 'en', channel: firstFormat?.channel ?? 'facebook', post_format: firstFormat?.post_format ?? 'feed_image' });
  const format = context.post_formats.find((f) => f.channel === setup.channel && f.post_format === setup.post_format);
  /** A Facebook text post (API #95, NRC-14): the caption is the whole post, with no image. */
  const textPost = format ? format.has_image === false : setup.post_format === 'text';

  const [createdId, setCreatedId] = useState<string | null>(null);
  const [conflictOpen, setConflictOpen] = useState(true);
  /** "Create draft" was pressed with no study chosen. */
  const [studyMissing, setStudyMissing] = useState(false);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const captionRef = useRef<HTMLTextAreaElement>(null);
  const disabled = ed.state.kind === 'readonly';

  /**
   * Create draft, as the prototype plays it: the page scrolls smoothly to the top, then the panel
   * slides in with the saving effect, which plays to the end before the draft's cards appear.
   * The save itself starts at once; only what is shown waits.
   */
  const [opening, setOpening] = useState<'no' | 'scrolling' | 'saving'>('no');
  const openTimers = useRef<number[]>([]);
  useEffect(() => () => openTimers.current.forEach((t) => window.clearTimeout(t)), []);
  const playOpening = () => {
    if (reducedMotion()) return;
    document.querySelector<HTMLElement>('[data-page-scroll]')?.scrollTo({ top: 0, behavior: 'smooth' });
    setOpening('scrolling');
    openTimers.current.push(
      window.setTimeout(() => setOpening('saving'), SCROLL_MS),
      window.setTimeout(() => setOpening('no'), SCROLL_MS + SAVING_MIN_MS),
    );
  };
  const stopOpening = () => {
    openTimers.current.forEach((t) => window.clearTimeout(t));
    openTimers.current = [];
    setOpening('no');
  };

  // Move to the draft's own address once it exists and the saving effect has played.
  useEffect(() => {
    if (!createdId || !ed.base || opening !== 'no') return;
    void navigate(`/marketing/create/${encodeURIComponent(createdId)}`, { state: { versioned: ed.base, justCreated: true, media } });
    // Once, when the draft is created: later saves change ed.base and must not navigate again.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see the line above
  }, [createdId, opening]);

  // A new conflict opens its dialog. Adjusted during render, not in an effect (no extra render pass).
  const [seenKind, setSeenKind] = useState(ed.state.kind);
  if (seenKind !== ed.state.kind) {
    setSeenKind(ed.state.kind);
    if (ed.state.kind === 'conflict') setConflictOpen(true);
  }

  // Focus the first field the server (or the local check) rejected.
  useEffect(() => {
    if (ed.errors.prompt) promptRef.current?.focus();
    else if (ed.errors.imageText) imageTextRef.current?.focus();
    else if (ed.errors.caption) captionRef.current?.focus();
  }, [ed.errors]);

  /** Obvious completeness and limits; the backend stays authoritative. */
  const localErrors = (): FieldErrors => {
    const e: FieldErrors = {};
    if (!ed.text.prompt.trim()) e.prompt = t('Describe the post you want.');
    else if (charCount(ed.text.prompt) > limits.prompt) e.prompt = t('Shorten the brief to {n} characters.', { n: limits.prompt });
    if (textPost && !ed.text.caption.trim()) e.caption = t('Write the caption. A text post is its caption only.');
    else if (charCount(ed.text.caption) > limits.caption) e.caption = t('Shorten the caption to {n} characters.', { n: limits.caption });
    if (wordsProblem) e.imageText = wordsProblem;
    return e;
  };

  const createDraft = async () => {
    if (!studyId) { setStudyMissing(true); return; }
    const e = localErrors();
    if (Object.keys(e).length) { ed.setErrors(e); return; }
    playOpening();
    const created = await ed.create(studyId, setup);
    // A refused save shows its message at once, not after the effect.
    if (!created) stopOpening();
    if (created) {
      void qc.invalidateQueries({ queryKey: ['creatives'] });
      setCreatedId(created.creative.id);
    }
  };

  const copyMine = async () => {
    try {
      await navigator.clipboard.writeText(`${ed.text.prompt}\n\n${ed.text.caption}`);
      toast(t('Your text is copied'), 'done');
    } catch {
      toast(t('Copy did not work in this browser'), 'waiting', t('Select the text in the fields and copy it by hand.'));
    }
  };

  const simulate = async (path: string, done: string) => {
    await http.post(path, z.unknown());
    toast(done, 'waiting');
  };

  const unsaved = !disabled && (ed.dirty || ed.state.kind === 'saving' || ed.state.kind === 'failed' || ed.state.kind === 'conflict');
  // Saving on screen: while the request runs (with reduced motion), or while the opening effect plays.
  const creating = opening !== 'no' || (!creative && ed.state.kind === 'saving');
  const stage = opening === 'scrolling' ? 'none'
    : panelStage({ hasDraft: !!creative && opening === 'no', creating, textPassed: !!creative && textPassed(checks, creative, editing), previewOpen });

  const form = (
    <Card>
      {readOnly && <Alert tone="waiting">{readOnlyReason}</Alert>}

      <Step n={1} icon="study" title="Study">
        <VStack gap={3} data-tour="create-study">
          {studyPicker?.(studyMissing && !studyId ? t('Choose a study.') : undefined)}
          {study ? <StudyFacts study={study} /> : <Text type="body" color="secondary">{t('Choose a study to see its approved facts.')}</Text>}
        </VStack>
      </Step>

      <Step n={2} icon="mega" title="Where it goes" hint={creative ? 'Fixed after the draft is created' : undefined}>
        {creative ? (
          <ChannelLabel text={`${formatLabel({ ...setup, aspect_ratio: format?.aspect_ratio }, t)} · ${languageLabel(setup.language, t)}`} />
        ) : (
          <Grid columns={{ minWidth: 220 }} gap={4} data-tour="create-format">
            <Select label={t('Post format')} info={t('The kind of post and the network it is for, for example a Facebook feed image. It sets the picture shape.')} value={formatKey(setup)} error={ed.errors.post_format}
              onChange={(e) => {
                const f = context.post_formats.find((x) => formatKey(x) === e.target.value);
                if (f) setSetup((s) => ({ ...s, channel: f.channel, post_format: f.post_format }));
                // A text post has no image, so no words on one.
                if (f?.has_image === false) { setWantsWords(false); ed.setField('imageText', ''); }
              }}>
              {context.post_formats.map((f) => <option key={formatKey(f)} value={formatKey(f)}>{formatLabel(f, t)}</option>)}
            </Select>
            <Select label={t('Language')} plain value={setup.language} error={ed.errors.language}
              onChange={(e) => { const l = context.languages.find((x) => x === e.target.value); if (l) setSetup((s) => ({ ...s, language: l })); }}>
              {context.languages.map((l) => <option key={l} value={l}>{languageLabel(l, t)}</option>)}
            </Select>
          </Grid>
        )}
      </Step>

      <Step n={3} icon="write" title="Write the post">
        <VStack gap={4}>
          {/* Media first (Praneeth, 10 Dec 2026): Image or Video, above the brief. */}
          {videoOn && (
            <MediaQuestion value={media} disabled={disabled || gen.active || gen.starting}
              onChange={(m) => {
                setMedia(m);
                // A video has no words on it: Video clears them, as No text does (earlier versions keep theirs).
                if (m === 'video') { setWantsWords(false); if (ed.text.imageText) ed.setField('imageText', ''); }
              }} />
          )}
          {/* data-flag-host: the words the last check flagged are underlined inside the box (TextFlags, src/index.css). */}
          <div data-flag-host="" data-tour="create-brief">
            <Textarea ref={promptRef} label={t('Brief')} required info={t(TERMS.create.brief.meaning)} rows={5} value={ed.text.prompt} disabled={disabled}
              limit={limits.prompt} error={ed.errors.prompt}
              onChange={(e) => ed.setField('prompt', e.target.value)} />
            <TextFlags target={promptRef} text={ed.text.prompt} ranges={flagRanges('prompt')} {...fixProps('prompt')} />
          </div>
          {wordsOn && !isVideo && !textPost && (
            <ImageTextQuestion limit={limits.imageText} withWords={withWords} canHaveWords={canHaveWords} disabled={disabled}
              onChoose={(w) => {
                setWantsWords(w);
                // No text clears the words (earlier versions keep theirs); With words opens the box ready to type.
                if (!w) ed.setField('imageText', '');
                else requestAnimationFrame(() => imageTextRef.current?.focus());
              }}
              words={ed.text.imageText} onWords={(v) => ed.setField('imageText', v)}
              error={ed.errors.imageText ?? wordsProblem} square={format?.aspect_ratio === '1:1'}
              textRef={imageTextRef} flags={flagRanges('imageText')} {...fixProps('imageText')} />
          )}
          <div data-flag-host="">
            <Textarea ref={captionRef} label={t('Caption')} required={textPost} rows={4} value={ed.text.caption} disabled={disabled}
              info={t(textPost ? 'The whole post: a text post has no image.' : 'The text posted with the image. Optional until you validate.')}
              limit={limits.caption} error={ed.errors.caption}
              onChange={(e) => ed.setField('caption', e.target.value)} />
            <TextFlags target={captionRef} text={ed.text.caption} ranges={flagRanges('caption')} {...fixProps('caption')} />
          </div>
          {study && <RequiredWording texts={study.facts.required_disclosures} />}
          {creative && !disabled && <FindingsToFix creative={creative} />}
        </VStack>
      </Step>

      {/* A text post (API #95, NRC-14) has no image: no image step, no generation, no upload. */}
      {!textPost && (
      <Step n={4} icon={isVideo ? 'film' : 'img'} title={isVideo ? 'Video' : 'Image'}
        aside={isVideo ? undefined : imageStepAside}>
        {creative && isVideo
          ? <VideoGenerationStep creative={creative} editing={editing} canGenerate={can('generation:run') && !disabled}
              eligibility={eligibility} job={videoJob ? gen.job : undefined} active={gen.active} unsettled={gen.unsettled}
              starting={gen.starting} onGenerate={(choice) => void gen.start(choice)}
              problem={gen.videoProblem} onChoiceChange={gen.clearRequestProblem}
              canStop={gen.canStop} stopping={gen.stopping} onStop={gen.stop}
              clipAssetId={gen.videoAssetId} videoCheck={videoChecks ? checks.find((c) => c.kind === 'video') : undefined}
              // The brief, caption and video together, on the same results page as for an image (15 Dec 2026).
              onCheckClip={videoChecks && can('validation:run') && !disabled && ed.state.kind === 'saved' && gen.videoAssetId
                ? () => void checksStart.start(creative, gen.videoAssetId, 'video', 'video') : undefined}
              checkingClip={checksStart.starting} />
          : isVideo
            ? <Text type="body" color="secondary">{t('The video is generated from the brief after the draft is created and the brief passes validation.')}</Text>
          : creative
          ? <GenerationStep creative={creative} editing={editing} canGenerate={can('generation:run') && !disabled}
              eligibility={eligibility} job={videoJob ? undefined : gen.job} active={gen.active} unsettled={gen.unsettled}
              pollingStopped={gen.pollingStopped} checking={gen.checking} onCheckAgain={gen.checkAgain}
              starting={gen.starting} onGenerate={(choice) => { setGenerateClicked(true); setReveal(false); void gen.start(choice); }} image={gen.videoAssetId && !gen.assetId ? undefined : asset.data}
              requestProblem={gen.requestProblem} onChoiceChange={gen.clearRequestProblem}
              canStop={gen.canStop} stopping={gen.stopping} onStop={gen.stop}
              imageCheck={checks.find((c) => c.kind === 'image')} onCharsLeft={setCharsLeft} startedWith={narrow ? startedWords : undefined}
              words={wordsOn ? creative.image_text ?? null : null}
              onValidateImage={can('validation:run') && !disabled && ed.state.kind === 'saved' && gen.assetId
                ? () => void checksStart.start(creative, gen.assetId, 'image') : undefined}
              validatingImage={checksStart.starting} />
          : <Text type="body" color="secondary">{t('The image is generated from the brief after the draft is created and the brief passes validation.')}</Text>}
        {/* No "Use an uploaded image" here (Praneeth, 15 Dec 2026): this step generates the image.
            UseUploadedImage.tsx is kept, unused, in case it comes back. */}
        {/* Create with AI only makes things (Praneeth, 15 Dec 2026): no "Check a video" from Media here; the
            generated video has "Validate the video" in its step. Media uploads belong to "Check a post I already have". */}
      </Step>
      )}

      {/* No "Images in this post" here (Praneeth, 15 Dec 2026): it adds pictures from Media, and Create with AI
          only generates. multiImage/ImagesInPost.tsx is kept, unused, in case it comes back. */}

      {!disabled && (
        <CardFoot>
          <Text type="supporting" color="secondary">
            {creative
              ? <>{t('Version {n} · saved {date}', { n: creative.version, date: fmtDateTime(creative.updated_at) })}</>
              : creating ? <span className="live-text">{t('Saving the draft…')}</span> : t('Nothing is saved until you create the draft.')}
          </Text>
          <StackItem size="fill">{null}</StackItem>
          {creative
            // No Save now button (14 Dec 2026): the draft saves by itself, so the foot says where saving is.
            ? <SaveState kind={ed.state.kind} />
            : creating
              ? <Button variant="primary" disabled>{t('Creating draft…')}</Button>
              : <Button variant="primary" data-tour="create-draft" tip="Saves the brief as a new draft. Nothing is saved before this; after it, changes save on their own." onClick={() => void createDraft()}>Create draft</Button>}
        </CardFoot>
      )}
    </Card>
  );

  const saveAlerts = (
    <>
      {/* A save problem is shown here, under the save status, so the fields being typed in do not move. */}
      {ed.state.kind === 'failed' && (
        <Alert tone="blocked" title={t(ed.state.message)}
          action={creative && ed.state.retryable ? <Button variant="secondary" size="sm" icon="refresh" onClick={() => void ed.save()}>Try again</Button> : undefined}>
          {t('Your text is still here.')}{ed.state.requestId && <> {t('Reference')} <Text type="code">{ed.state.requestId}</Text>.</>}
        </Alert>
      )}
      {ed.state.kind === 'conflict' && !conflictOpen && (
        <Alert tone="blocked" title={t('Someone saved a newer version')}
          action={<Button variant="secondary" size="sm" onClick={() => setConflictOpen(true)}>Resolve</Button>}>
          {t('Autosave is paused until you choose which text to keep.')}
        </Alert>
      )}
    </>
  );

  // The final preview shows saved versions only.
  const finalPreviewProps = creative ? {
    href: `/marketing/create/${encodeURIComponent(creative.id)}/preview`,
    onClick: (e: { preventDefault: () => void }) => { if (ed.dirty) { e.preventDefault(); toast(t('Save your changes first'), 'waiting', t('The final preview shows saved versions only.')); } },
  } : undefined;

  const card = (c: PanelCard): ReactNode => {
    if (!creative) return null;
    switch (c) {
      case 'preview':
        return (
          // Drops in when the first image is generated (src/index.css, data-panel-preview).
          <VStack key="preview" gap={4} data-panel-preview="">
            <HStack gap={2} vAlign="center" wrap="wrap" data-tour="create-preview">
              <Heading level={2}>{t('Preview')}</Heading>
              <StackItem size="fill">{null}</StackItem>
              <SaveStatus state={ed.state} version={creative.version} />
            </HStack>
            {saveAlerts}
            <PostPreview tenantName={context.tenant.name} caption={ed.text.caption} format={format}
              // While a video is made the preview shows the same "being made" glass with video words, then the clip (15 Dec 2026).
              media={isVideo ? 'video' : 'image'}
              generating={(gen.active || gen.starting) && (isVideo || !videoJob)}
              progress={gen.job && !videoJob ? jobProgress(gen.job) : isVideo ? { step: 2, label: 'Making the video', detail: '' } : undefined} reveal={reveal && !isVideo}
              // A version whose file is a clip plays it in the same place (GeneratedImagePreview draws a video as a player).
              // Video chosen: the preview shows the clip, never an earlier picture of the draft (15 Dec 2026).
              image={isVideo
                ? (gen.videoAssetId ? { assetId: gen.videoAssetId, alt: t('Generated video for version {n}', { n: creative.version }) } : undefined)
                : gen.assetId ?? gen.videoAssetId
                  ? { assetId: (gen.assetId ?? gen.videoAssetId)!, alt: gen.videoAssetId && !gen.assetId ? t('Generated video for version {n}', { n: creative.version }) : imageAltForBrief(creative.current_prompt) }
                  : undefined} />
            <Button variant="secondary" block {...finalPreviewProps}>{t('Open final preview')}</Button>
          </VStack>
        );
      case 'cost':
        return <PostCost key="cost" creativeId={creative.id} />;
      case 'checks':
        return (
          <ReadinessCard key="checks" creative={creative} editing={editing} checks={checks}
            generation={textPost ? { variant: 'neutral', text: t('No image'), note: t('A text post is its caption only.') }
              : generationView(t, editing, eligibility.data, isApiError(eligibility.error) && eligibility.error.kind === 'not_implemented')}
            actions={can('validation:run') && !disabled && ed.state.kind === 'saved' ? {
              brief: { onClick: () => void validation.start(creative, 'brief'), busy: validation.startingKind === 'brief' },
              text: { onClick: () => void validation.start(creative, 'text'), busy: validation.startingKind === 'text', disabled: !creative.caption?.trim() },
              ...(textPost ? {}
                : gen.videoAssetId ? { video: { onClick: () => void validation.start(creative, 'video', gen.videoAssetId), busy: validation.startingKind === 'video' } }
                : { image: { onClick: () => void validation.start(creative, 'image', gen.assetId), busy: validation.startingKind === 'image', disabled: !gen.assetId } }),
            } : {}}
            review={reviewOn ? reviewView(t, creative.id, creative.version, editing, reviews.data) : undefined}
            oneClick={oneClickInDev ? undefined : {
              onClick: () => void checksStart.start(creative, gen.assetId),
              busy: checksStart.starting,
              disabled: !(can('validation:run') && !disabled && ed.state.kind === 'saved') || !!wordsProblem,
              given: [
                'brief', ...(wordsOn && creative.image_text?.trim() ? ['image_text' as const] : []),
                ...(creative.caption?.trim() ? ['text' as const] : []), ...(gen.assetId ? ['image' as const] : []),
                // The clip has its own check, started in the Video step (it reads frames and speech, and takes longer).
                ...(gen.videoAssetId && videoChecks ? ['video' as const] : []),
              ],
              resultsHref: lastSet?.version === creative.version ? checksPath(creative.id, lastSet) : undefined,
            }} />
        );
      case 'versions':
        return (
          <VersionHistory key="versions" creative={creative} current={ed.text} readOnly={disabled || ed.state.kind === 'conflict'}
            onRestore={(v) => {
              ed.setField('prompt', v.current_prompt);
              ed.setField('caption', v.caption ?? '');
              ed.setField('imageText', v.image_text ?? '');
              setWantsWords(!!v.image_text);
              toast(t('Version {n} text is in the editor', { n: v.version }), 'done', t('It saves as a new version; nothing earlier is changed.'));
              // After the dialog has closed and returned focus to its trigger.
              requestAnimationFrame(() => promptRef.current?.focus());
            }} />
        );
    }
  };

  const cards = panelCards(stage);
  const dialogs = (
    <>
      {ed.state.kind === 'conflict' && (
        <ConflictDialog open={conflictOpen} server={ed.state.server} mine={ed.text}
          onClose={() => setConflictOpen(false)}
          onUseTheirs={ed.takeServerVersion}
          onSaveMine={ed.saveMineOnTop}
          onCopyMine={() => void copyMine()} />
      )}
      <UnsavedChangesPrompt when={unsaved}
        message={creative ? t('Your latest changes are not saved yet. If you leave now they are lost.') : t('This brief is not saved. Create the draft first, or your text is lost.')} />
    </>
  );

  if (stage === 'none') {
    // No draft yet: the form stands alone in the middle until it is saved.
    return (
      <HStack hAlign="center">
        <VStack gap={4} width="100%" maxWidth={880}>
          {saveAlerts}
          {form}
        </VStack>
        {dialogs}
      </HStack>
    );
  }

  return (
    // The post and the panel scroll separately on wide screens.
    <TwoColumn mainLabel={t('Post')} sideLabel={t('Preview and checks')} mainScrollbar>
      {form}
      {/* Slides in when the draft is created (src/index.css, data-create-panel). */}
      <VStack gap={4} data-create-panel={slideIn ? 'slide' : justCreated ? 'fade' : 'still'}>
        {stage === 'saving' ? <SavingPanel /> : (
          <>
            {!cards.includes('preview') && (
              <>
                {/* Before an image there is no Preview card; the final preview stays one click away. */}
                <HStack gap={2} vAlign="center" wrap="wrap">
                  {finalPreviewProps && <Button variant="link" size="sm" {...finalPreviewProps}>{t('Open final preview')}</Button>}
                  <StackItem size="fill">{null}</StackItem>
                  <SaveStatus state={ed.state} version={creative?.version} />
                </HStack>
                {saveAlerts}
              </>
            )}
            {cards.map(card)}
          </>
        )}
        {simTools && creative && !disabled && (
          <Card>
            <CardHead title="Simulation tools" icon="warn" />
            <CardBody>
              <Button variant="ghost" size="sm" onClick={() => void simulate(`/__sim/creatives/${creative.id}/concurrent-edit`, 'A colleague saved a newer version')}>Someone else saves a newer version</Button>
              <Button variant="ghost" size="sm" onClick={() => void simulate('/__sim/fail-next-save', 'The next save will fail')}>Make the next save fail</Button>
              <Button variant="ghost" size="sm" onClick={() => void simulate('/__sim/next-image-low-ocr', 'The next image check will find unclear words')}>Make the next image check find unclear words</Button>
              <Button variant="ghost" size="sm" onClick={() => void simulate('/__sim/next-image-regions', 'The next image check will mark areas on the image')}>Make the next image check mark areas on the image</Button>
            </CardBody>
          </Card>
        )}
      </VStack>
      {dialogs}
    </TwoColumn>
  );
}

/** Where autosave is, as a word plus a colour; a failed save or a conflict also shows a toast with what to do. */
function SaveState({ kind }: { kind: string }): ReactElement | null {
  const t = useT();
  const s = ({
    dirty: { variant: 'neutral', word: 'Saving…', tip: 'Your changes save by themselves a moment after you stop typing.' },
    saving: { variant: 'neutral', word: 'Saving…', tip: 'Your changes save by themselves a moment after you stop typing.' },
    saved: { variant: 'done', word: 'Saved', tip: 'Every change is saved. Changes save by themselves; there is nothing to press.' },
    failed: { variant: 'blocked', word: 'Not saved', tip: 'The last change was not saved. Your text is still here; the message at the corner says what to do.' },
    conflict: { variant: 'waiting', word: 'Autosave paused', tip: 'Someone saved a newer version. Choose which text to keep, then saving goes on.' },
  } as const)[kind as 'saved'];
  if (!s) return null;
  return <Tooltip text={t(s.tip)}><Badge variant={s.variant}>{t(s.word)}</Badge></Tooltip>;
}
