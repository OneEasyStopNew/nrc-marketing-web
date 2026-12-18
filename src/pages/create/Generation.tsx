import { useRef, useState, type ReactElement, type ReactNode } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { AspectRatio } from '@astryxdesign/core/AspectRatio';
import { Card as AxCard } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Stack } from '@astryxdesign/core/Stack';
import { Step, Stepper, type StepStatus } from '@astryxdesign/core/Stepper';
import { Text } from '@/components/ui/Text';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import type { UseQueryResult } from '@tanstack/react-query';
import { isPlaceholderImage, type Asset } from '@/api/assets';
import type { Creative, GenerationEligibility } from '@/api/creatives';
import { isApiError } from '@/api/errors';
import { failureText, JOB_STEP_SHORT, JOB_STEPS, jobProgress, type Job, type JobProgress } from '@/api/jobs';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Alert } from '@/components/ui/Misc';
import type { RequestProblem } from '@/api/generationModels';
import type { ImageChoice } from '@/api/jobs';
import { useInDevelopment } from '@/pages/shared/ui';
import { generationAnnouncement } from './generationRules';
import { useT } from '@/context/LanguageContext';
import type { Tx } from './tx';
import type { CheckView } from './useDraftChecks';
import { EMPTY_CHOICE, ModelChoice, choiceToRequest, useGenerationModels } from './ModelChoice';

/**
 * Step 4 of the composer: generate the image for the current version.
 *
 * The button follows the server's eligibility answer for this exact version;
 * a passed badge from an earlier version never enables it. Generation
 * finishing says nothing about validation or approval of the image.
 */
export function GenerationStep({ creative, editing, canGenerate, eligibility, job, active, unsettled, pollingStopped, checking, onCheckAgain, starting, onGenerate, image, requestProblem, onChoiceChange, canStop = false, stopping = false, onStop, imageCheck, onCharsLeft, startedWith, words = null, onValidateImage, validatingImage = false }: {
  creative: Creative;
  /** Unsaved or saving edits: the saved version is about to change. */
  editing: boolean;
  /** The role may generate and the draft is not read-only. */
  canGenerate: boolean;
  eligibility: UseQueryResult<GenerationEligibility>;
  job: Job | undefined;
  /** The job is still working. */
  active: boolean;
  /** The job waits on reconciliation or a person: Generate stays off. */
  unsettled: boolean;
  /** Automatic checking stopped for an unfinished job past its polling window. */
  pollingStopped: boolean;
  checking: boolean;
  onCheckAgain: () => void;
  starting: boolean;
  /** Starts a job; choice is the model and image text when model choice is on (NRC-21). */
  onGenerate: (choice?: ImageChoice) => void;
  image: Asset | undefined;
  /** Why the last start was refused, for the field it is about. */
  requestProblem?: RequestProblem | null;
  onChoiceChange?: () => void;
  /** The running job may be stopped (NRC-21): it is working and was not asked to stop yet. */
  canStop?: boolean;
  stopping?: boolean;
  /** Asks the backend to stop the job; the page then follows it until the backend confirms. */
  onStop?: () => Promise<void>;
  /** The image check of the current version (its final validation), from the draft's checks. */
  imageCheck?: CheckView;
  /** Characters the chosen model leaves for the brief, for the step header once an image exists. */
  onCharsLeft?: (left: number | null) => void;
  /** What the running job was started with, shown in the panel when the step header has no room for it. */
  startedWith?: string;
  /**
   * The words on the image saved with this version ("Write the post"), or null for No text.
   * They are drawn exactly as saved and validated; this step never changes them.
   */
  words?: string | null;
  /** Validates this version with its image and opens the results on the Image tab; offered until the image is checked. */
  onValidateImage?: () => void;
  validatingImage?: boolean;
}): ReactElement {
  const t = useT();
  const [confirmStop, setConfirmStop] = useState(false);
  // The step keeps its size while an image is made, so the page never jumps or cuts the step off.
  const narrow = useMediaQuery('(max-width: 640px)');
  const body = useRef<HTMLElement>(null);
  const [heldHeight, setHeldHeight] = useState<number | null>(null);
  const modelChoice = !useInDevelopment('modelChoice');
  const models = useGenerationModels(modelChoice);
  const [picked, setPicked] = useState(EMPTY_CHOICE.model);
  const choice = { text: !!words?.trim(), model: picked, imageText: words ?? '' };
  const request = modelChoice ? choiceToRequest(choice, models.data) : undefined;
  const e = eligibility.data;
  const notConnected = isApiError(eligibility.error) && eligibility.error.kind === 'not_implemented';
  const why = editing
    ? t('Save your changes, then validate this version. The image is generated from a validated brief.')
    : notConnected
      ? t('Image generation is not connected in this build yet.')
      : eligibility.isError
        ? t('Could not check whether this version can be generated. Reload the page to try again.')
        : !e
          ? t('Checking whether this version can be generated.')
          : e.message;
  const eligible = !editing && !!e?.eligible;
  const progress = job ? jobProgress(job) : undefined;
  // The model row shows before validation too (the Create post design); Generate waits for the server's yes.
  const showChoice = canGenerate && modelChoice && !active;
  /** What must happen before generating, under the model row. */
  const before = editing || e?.reason !== 'NOT_VALIDATED'
    ? why
    : choice.text
      ? t('Validate the brief and the image text first. The caption isn\'t needed to generate.')
      : t('Validate the brief first. The caption isn\'t needed to generate.');
  const note = !eligible && !unsettled
    ? <HStack gap={2} vAlign="center"><Icon name="minus-circle" color="secondary" /><Text type="body" color="secondary">{before}</Text></HStack>
    : undefined;
  /** Starts a job, first holding the step at its current height until the job ends. */
  const generate = (r: ImageChoice | undefined) => {
    setHeldHeight(body.current?.offsetHeight ?? null);
    onGenerate(r);
  };
  const generateButton = (
    <Button variant={image || !eligible ? 'secondary' : 'primary'} icon="img" loading={starting}
      disabled={!eligible || active || unsettled || request === null} onClick={() => generate(request ?? undefined)}>
      {image ? 'Generate again' : 'Generate image'}
    </Button>
  );
  const checkAgain = (
    <Button variant="secondary" size="sm" icon="refresh" loading={checking} onClick={onCheckAgain}>Check again</Button>
  );

  const minHeight = Math.max(narrow ? 0 : STEP_MIN_HEIGHT, (active || starting) && heldHeight ? heldHeight : 0) || undefined;

  return (
    <VStack gap={3} ref={body} minHeight={minHeight}>
      {/* Mounted for the step's whole life, so screen readers hear each change of its text (JS-82). */}
      <VisuallyHidden><span role="status" aria-live="polite">{generationAnnouncement({ job, starting, pollingStopped, t })}</span></VisuallyHidden>

      {image && !active && <ImageJourney image={image} version={creative.version} check={imageCheck} />}
      {image && !active && onValidateImage && !imageCheck?.inProgress && imageCheck?.variant !== 'done' && (
        <HStack>
          {/* Secondary: the draft card's "Validate version" is the page's one primary action (CLAUDE.md). */}
          <Button variant="secondary" icon="shield" loading={validatingImage} onClick={onValidateImage}>Validate the image</Button>
        </HStack>
      )}

      {active && job && progress && (
        <VStack gap={2}>
          <JobPanel progress={progress} stopRequested={job.state === 'CANCEL_REQUESTED'} startedWith={startedWith}
            stop={canGenerate && canStop && onStop
              ? <Button variant="danger" size="sm" icon="stop" loading={stopping} onClick={() => setConfirmStop(true)}>Stop</Button>
              : null} />
          <Text type="supporting" color="secondary">{t('You can leave this page. The job keeps running.')}</Text>
        </VStack>
      )}
      <AlertDialog isOpen={confirmStop} onOpenChange={setConfirmStop} title={t('Stop generating this image?')}
        description={t('The image service is asked to stop. Credits it has already used may not be returned. Your draft and its brief are kept.')}
        actionLabel={t('Stop generating')} cancelLabel={t('Keep generating')} isActionLoading={stopping}
        onAction={async () => { await onStop?.(); setConfirmStop(false); }} />

      {pollingStopped && (
        <Alert tone="waiting" title={t('Automatic checking has stopped')} action={checkAgain}>
          {t('This generation has taken longer than expected, so the page no longer checks it by itself. Checking again does not start a new image.')}
        </Alert>
      )}

      {!active && job?.state === 'FAILED' && (
        <Alert tone="blocked" title={t('The image could not be generated')}>
          {`${t(failureText(job.failure_code, job.failure_message))} ${t('Nothing was saved.')}`}
        </Alert>
      )}
      {job?.state === 'UNKNOWN' && (
        <Alert tone="waiting" title={t('The result is being confirmed')}>
          {t('The image service did not confirm whether an image was made. It is being checked with the same request, so you are not charged twice.')}{' '}
          {t('Generating again is turned off until this is settled.')} {t('Job reference')} <Text type="code">{job.job_id}</Text>.
        </Alert>
      )}
      {job?.state === 'NEEDS_REVIEW' && (
        <Alert tone="waiting" title={t('A person is reviewing this generation')}>
          {t('The image service\'s answer could not be settled automatically. Generating again is turned off until the review is finished.')}{' '}
          {t('Job reference')} <Text type="code">{job.job_id}</Text>.
        </Alert>
      )}
      {!active && job?.state === 'CANCELLED' && <Alert tone="info" title={t('Stopped')}>{t('The generation was stopped and no image was saved. You can generate again when you are ready.')}</Alert>}

      {/* When generating is allowed the step header and the steps above say so; otherwise the reason is shown here. */}
      {!active && !unsettled && !showChoice && (image ? !eligible : true) && <Text type="body" color="secondary">{why}</Text>}

      {showChoice
        ? (
          <ModelChoice value={choice} brief={creative.current_prompt} problem={requestProblem ?? null} disabled={active || unsettled || starting}
            onChange={(v) => { setPicked(v.model); onChoiceChange?.(); }} action={generateButton} note={note} compact={!!image} onCharsLeft={onCharsLeft} />
        )
        : canGenerate && !active && <HStack>{generateButton}</HStack>}
    </VStack>
  );
}

/**
 * Room the image step keeps on wider screens: the height of the running panel
 * and its note. The choice row, the image steps and the running panel then all
 * fit in the same space, so pressing Generate swaps what is inside without
 * moving anything else on the page.
 */
const STEP_MIN_HEIGHT = 188;

/**
 * The running job: what the server is doing now, the step it is on, and Stop.
 * The five parts of the bar are the backend's known steps. A finished step is
 * solid and the current one shimmers: that marks "working on it", not a
 * measured percentage, which the backend does not report. The line that says
 * what is happening shimmers too, so there is no spinner. The shimmer is the
 * `.live-text` and `.job-part` exception in index.css; it stands still when
 * the reader asked for reduced motion.
 */
export function JobPanel({ progress, stopRequested, stop, startedWith }: { progress: JobProgress; stopRequested: boolean; stop: ReactNode; startedWith?: string }): ReactElement {
  const t = useT();
  const narrow = useMediaQuery('(max-width: 640px)');
  const n = JOB_STEPS.length;
  const current = progress.step;
  return (
    <AxCard variant="muted" padding={4}>
      <VStack gap={3}>
        <HStack gap={3} vAlign="center" wrap="wrap">
          {/* The wording sits in its own span so it can still be found exactly; the dots only say "still going". */}
          <Text type="large"><span className="live-text"><span>{stopRequested ? t('Stop requested') : t(progress.label)}</span>…</span></Text>
          {!stopRequested && <Text type="body" color="secondary">{t('Step {a} of {b}', { a: current + 1, b: n })}</Text>}
          <StackItem size="fill">{null}</StackItem>
          {stop}
        </HStack>
        <Text type="supporting" color="secondary">{t(progress.detail)}</Text>
        {startedWith && <Text type="supporting" color="secondary">{startedWith}</Text>}
        {!stopRequested && (
          <HStack gap={2} role="progressbar" aria-label={t('Image generation progress')} aria-valuemin={1} aria-valuemax={n} aria-valuenow={current + 1}
            aria-valuetext={t('Step {a} of {b}: {name}', { a: current + 1, b: n, name: t(JOB_STEPS[current]) })}>
            {JOB_STEPS.map((name, i) => (
              <StackItem key={name} size="fill">
                <VStack gap={1}>
                  {/* One part of the bar. The bar as a whole is what assistive technology reads (role above). */}
                  <span className="job-part" data-part={i < current ? 'done' : i === current ? 'current' : 'upcoming'} aria-hidden="true" />
                  {!narrow && (i === current
                    ? <Text type="supporting"><span className="live-text">{t(JOB_STEP_SHORT[i])}…</span></Text>
                    : <Text type="supporting" color={i < current ? 'primary' : 'secondary'}>{t(JOB_STEP_SHORT[i])}</Text>)}
                </VStack>
              </StackItem>
            ))}
          </HStack>
        )}
      </VStack>
    </AxCard>
  );
}

/**
 * Where the post stands once it has an image: the picture, then three steps.
 * "Final validation" follows the real image check of this version; "Review"
 * stays not started, because nothing is approved or published by this screen.
 */
function ImageJourney({ image, version, check }: { image: Asset; version: number; check: CheckView | undefined }): ReactElement {
  const t = useT();
  const narrow = useMediaQuery('(max-width: 640px)');
  const passed = check?.variant === 'done';
  const final = finalValidation(check, t);
  const made = isPlaceholderImage(image) ? 'Placeholder' : 'Made';
  // Where the picture came from (NRC-21 provenance): the service and model the backend recorded.
  const source = image.provider ? ` · ${image.provider}${image.model ? ` (${image.model})` : ''}` : '';
  return (
    <Stack direction={narrow ? 'vertical' : 'horizontal'} gap={5} vAlign={narrow ? undefined : 'center'}>
      <VStack width={96}>
        <AspectRatio ratio={1} fit="cover">
          {image.download_url
            ? <img src={image.download_url} alt="" />
            : <Center axis="both" height="100%"><Icon name="img" size={24} color="secondary" /></Center>}
        </AspectRatio>
      </VStack>
      <StackItem size="fill">
        <Stepper label={t('Where this post is')} activeStep={passed ? 2 : 1} orientation={narrow ? 'vertical' : 'horizontal'} density="compact">
          <Step step={0} label={t('Image ready')} status="success" description={t('{made} for version {n} · {w}×{h}{source}', { made: t(made), n: version, w: image.width_px, h: image.height_px, source })} />
          {/* Icons, not the Stepper's numbers: its numbers are drawn at 10px, under the 11px minimum. */}
          <Step step={1} label={t('Final validation')} status={final.status} description={final.text}
            indicator={passed ? 'auto' : <Icon name="shield" />} />
          <Step step={2} label={t('Review')} description={t('Nothing is approved or published until then')} indicator={<Icon name="eye" />} />
        </Stepper>
      </StackItem>
    </Stack>
  );
}

/** The final-validation step from the image check: its colour and what it means. */
function finalValidation(check: CheckView | undefined, t: Tx): { status: StepStatus | undefined; text: string } {
  if (!check || check.variant === 'neutral') return { status: 'warning', text: t('Needed before review') };
  if (check.inProgress) return { status: 'accent', text: t('Checking the image…') };
  if (check.variant === 'done') return { status: 'success', text: t('Passed the assessed checks') };
  if (check.text === t('Needs review')) return { status: 'warning', text: t('A person must decide on the findings') };
  if (check.text === t('Out of date')) return { status: 'warning', text: t('Out of date: check the image again') };
  if (check.text === t('Could not finish')) return { status: 'error', text: t('Did not finish: run the check again') };
  return { status: 'error', text: t('Failed: fix it before review') };
}

