import { useState, type ReactElement } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import type { UseQueryResult } from '@tanstack/react-query';
import { isPlaceholderImage, type Asset } from '@/api/assets';
import type { Creative, GenerationEligibility } from '@/api/creatives';
import { isApiError } from '@/api/errors';
import { failureText, JOB_STEPS, jobProgress, type Job } from '@/api/jobs';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Alert, ProgressBar } from '@/components/ui/Misc';
import type { RequestProblem } from '@/api/generationModels';
import type { ImageChoice } from '@/api/jobs';
import { useInDevelopment } from '@/pages/shared/ui';
import { generationAnnouncement } from './generationRules';
import { EMPTY_CHOICE, ModelChoice, choiceToRequest, useGenerationModels } from './ModelChoice';

/**
 * Step 4 of the composer: generate the image for the current version.
 *
 * The button follows the server's eligibility answer for this exact version;
 * a passed badge from an earlier version never enables it. Generation
 * finishing says nothing about validation or approval of the image.
 */
export function GenerationStep({ creative, editing, canGenerate, eligibility, job, active, unsettled, pollingStopped, checking, onCheckAgain, starting, onGenerate, image, requestProblem, onChoiceChange, canStop = false, stopping = false, onStop }: {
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
}): ReactElement {
  const [confirmStop, setConfirmStop] = useState(false);
  const modelChoice = !useInDevelopment('modelChoice');
  const models = useGenerationModels(modelChoice);
  const [choice, setChoice] = useState(EMPTY_CHOICE);
  const request = modelChoice ? choiceToRequest(choice, models.data) : undefined;
  const e = eligibility.data;
  const notConnected = isApiError(eligibility.error) && eligibility.error.kind === 'not_implemented';
  const why = editing
    ? 'Save your changes, then validate this version. The image is generated from a validated brief.'
    : notConnected
      ? 'Image generation is not connected in this build yet.'
      : eligibility.isError
        ? 'Could not check whether this version can be generated. Reload the page to try again.'
        : !e
          ? 'Checking whether this version can be generated.'
          : e.message;
  const eligible = !editing && !!e?.eligible;
  const progress = job ? jobProgress(job) : undefined;
  const checkAgain = (
    <Button variant="secondary" size="sm" icon="refresh" loading={checking} onClick={onCheckAgain}>Check again</Button>
  );

  return (
    <VStack gap={3}>
      {/* Mounted for the step's whole life, so screen readers hear each change of its text (JS-82). */}
      <VisuallyHidden><span role="status" aria-live="polite">{generationAnnouncement({ job, starting, pollingStopped })}</span></VisuallyHidden>

      {image && !active && (
        <VStack gap={1}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Badge variant="done">Image ready</Badge>
            <Text type="supporting" color="secondary">
              For version {creative.version} · {image.width_px}×{image.height_px}
              {image.provider && ` · ${image.provider}${image.model ? ` (${image.model})` : ''}`}
              {isPlaceholderImage(image) && ' · placeholder picture from the staging service, not a generated image'}
            </Text>
          </HStack>
          <Text type="supporting" color="secondary">The image still needs its final validation before review. Generating it does not approve or publish anything.</Text>
        </VStack>
      )}

      {active && progress && (
        <VStack gap={2}>
          <ProgressBar value={progress.step} max={JOB_STEPS.length - 1} label={progress.label}
            valueLabel={`Step ${progress.step + 1} of ${JOB_STEPS.length}`} ariaLabel="Image generation progress" />
          <Text type="supporting" color="secondary">You can keep this page open or come back; the job continues.</Text>
          {canGenerate && canStop && onStop && (
            <HStack>
              <Button variant="danger-outline" size="sm" icon="x" loading={stopping} onClick={() => setConfirmStop(true)}>Stop generating</Button>
            </HStack>
          )}
        </VStack>
      )}
      <AlertDialog isOpen={confirmStop} onOpenChange={setConfirmStop} title="Stop generating this image?"
        description="The image service is asked to stop. Credits it has already used may not be returned. Your draft and its brief are kept."
        actionLabel="Stop generating" cancelLabel="Keep generating" isActionLoading={stopping}
        onAction={async () => { await onStop?.(); setConfirmStop(false); }} />

      {job?.state === 'CANCEL_REQUESTED' && (
        <Alert tone="waiting" title="Stop requested">
          Waiting for the image service to confirm that it stopped. If the image was already finished, it is shown here instead.
        </Alert>
      )}

      {pollingStopped && (
        <Alert tone="waiting" title="Automatic checking has stopped" action={checkAgain}>
          This generation has taken longer than expected, so the page no longer checks it by itself. Checking again does not start a new image.
        </Alert>
      )}

      {!active && job?.state === 'FAILED' && (
        <Alert tone="blocked" title="The image could not be generated">
          {failureText(job.failure_code, job.failure_message)} Nothing was saved.
        </Alert>
      )}
      {job?.state === 'UNKNOWN' && (
        <Alert tone="waiting" title="The result is being confirmed">
          The image service did not confirm whether an image was made. It is being checked with the same request, so you are not charged twice.
          Generating again is turned off until this is settled. Job reference <Text type="code">{job.job_id}</Text>.
        </Alert>
      )}
      {job?.state === 'NEEDS_REVIEW' && (
        <Alert tone="waiting" title="A person is reviewing this generation">
          The image service&apos;s answer could not be settled automatically. Generating again is turned off until the review is finished.
          Job reference <Text type="code">{job.job_id}</Text>.
        </Alert>
      )}
      {!active && job?.state === 'CANCELLED' && <Alert tone="info" title="Stopped">The generation was stopped and no image was saved. You can generate again when you are ready.</Alert>}

      {!active && !unsettled && <Text type="body" color="secondary">{image && eligible ? 'Editing the brief does not change this image. Generate again if it should match a new brief.' : why}</Text>}

      {canGenerate && modelChoice && eligible && (
        <ModelChoice value={choice} brief={creative.current_prompt} problem={requestProblem ?? null} disabled={active || unsettled || starting}
          onChange={(v) => { setChoice(v); onChoiceChange?.(); }} />
      )}

      {canGenerate && (
        <HStack>
          <Button variant={image ? 'secondary' : 'primary'} icon="img" loading={starting}
            disabled={!eligible || active || unsettled || request === null} onClick={() => onGenerate(request ?? undefined)}>
            {image ? 'Generate a new image' : 'Generate image'}
          </Button>
        </HStack>
      )}
    </VStack>
  );
}
