import { useState, type ReactElement } from 'react';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Text } from '@/components/ui/Text';
import { useSession } from '@/auth/AuthProvider';
import { useAsset } from '@/api/assets';
import type { Creative, GenerationEligibility } from '@/api/creatives';
import type { Job, JobState, VideoChoice } from '@/api/jobs';
import { videoModelsApi, type VideoModelList, type VideoRequestProblem } from '@/api/videoModels';
import { ImageFrame, videoFrameRatio } from '@/components/media/ImageFrame';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { InfoTip } from '@/components/ui/InfoTip';
import { Alert, SkeletonRows } from '@/components/ui/Misc';
import { Selector } from '@/components/ui/Selector';
import {
  EMPTY_VIDEO_CHOICE, chosenVideoModel, estimateUsd, lengthsFor, maxUnderCap, modelForResolution, offersSound, overCap, resolutionsOf, settle, shapeLabel, shapesFor,
  usd, videoChoiceToRequest, type VideoChoiceValue,
} from './videoChoiceRules';

export function useVideoModels(enabled: boolean): UseQueryResult<VideoModelList> {
  const { context } = useSession();
  return useQuery({ queryKey: ['video-models', context.tenant.tenant_id], queryFn: ({ signal }) => videoModelsApi.list(signal), enabled, staleTime: 5 * 60_000 });
}

/** Where a video job is, in plain words. A video can take a couple of minutes. */
function videoJobWords(state: JobState): { tone: 'waiting' | 'done' | 'blocked' | 'info'; title: string; detail?: string } {
  switch (state) {
    case 'QUEUED': return { tone: 'waiting', title: 'Waiting to start', detail: 'The video starts as soon as a generation slot is free.' };
    case 'RUNNING':
    case 'WAITING_PROVIDER': return { tone: 'waiting', title: 'The video is being generated', detail: 'This can take a couple of minutes. You can leave this page; the job keeps running.' };
    case 'CANCEL_REQUESTED': return { tone: 'waiting', title: 'Stop requested, waiting for confirmation' };
    case 'SUCCEEDED': return { tone: 'done', title: 'The video is made', detail: 'It still needs its own check before it is used.' };
    case 'CANCELLED': return { tone: 'info', title: 'Stopped', detail: 'No video was made.' };
    case 'FAILED': return { tone: 'blocked', title: 'The video could not be made' };
    case 'UNKNOWN': return { tone: 'waiting', title: 'Being confirmed with the video service' };
    case 'NEEDS_REVIEW': return { tone: 'waiting', title: 'A person is reviewing this generation' };
    default: return { tone: 'waiting', title: 'Being confirmed' };
  }
}

/**
 * Step 4 of Create post when step 3 chose Video (NRC-10, Firoz's API PR #108, not merged).
 *
 * Model, length, sound, resolution and shape all come from GET /video-models: resolution is the
 * chosen model's own, so it is shown, not picked. The estimate is the provider's price per second,
 * never the bill; a clip over the per-clip limit cannot be started (the backend refuses it too).
 * The button follows the server's eligibility answer for this exact version, as images do.
 */
export function VideoGenerationStep({ creative, editing, canGenerate, eligibility, job, active, unsettled, starting, onGenerate, problem, onChoiceChange, canStop, stopping, onStop, onValidate, validating }: {
  creative: Creative;
  editing: boolean;
  canGenerate: boolean;
  eligibility: UseQueryResult<GenerationEligibility>;
  /** The video job of the current version, if this tab started one. */
  job: Job | undefined;
  active: boolean;
  unsettled: boolean;
  starting: boolean;
  onGenerate: (choice: VideoChoice) => void;
  problem: VideoRequestProblem | null;
  onChoiceChange: () => void;
  canStop: boolean;
  stopping: boolean;
  onStop: () => Promise<void>;
  /** Validate the generated video, as "Validate the image" does for an image (15 Dec 2026). Absent when it cannot be done. */
  onValidate?: (assetId: string) => void;
  validating?: boolean;
}): ReactElement {
  const q = useVideoModels(true);
  const [value, setValue] = useState<VideoChoiceValue>(EMPTY_VIDEO_CHOICE);
  const result = useAsset(job?.state === 'SUCCEEDED' ? job.result_asset_id : null);

  if (q.isPending) return <SkeletonRows rows={3} />;
  if (q.isError) return <Alert tone="waiting" title="The video models could not be loaded">Reload the page to try again. Nothing is generated without a model.</Alert>;
  const list = q.data;
  const model = chosenVideoModel(value, list.items);
  if (!model) return <Alert tone="waiting" title="No video models are enabled for your organisation">Ask an administrator to enable one.</Alert>;

  const v = settle(value, model);
  const shapes = shapesFor(model);
  const resolutions = resolutionsOf(list.items);
  const change = (next: Partial<VideoChoiceValue>) => { onChoiceChange(); setValue({ ...v, ...next }); };
  const request = videoChoiceToRequest(v, list);
  const cost = estimateUsd(model, v.seconds, v.sound);
  const tooDear = overCap(list, model, v.seconds, v.sound);
  const longest = maxUnderCap(model, v.sound);
  const eligible = !editing && eligibility.data?.eligible === true;
  const busy = active || unsettled || starting;
  const locked = !canGenerate || busy;
  const fieldError = (f: VideoRequestProblem['field']) => (problem?.field === f ? { type: 'error' as const, message: problem.message } : undefined);
  const words = job ? videoJobWords(job.state) : null;
  const video = result.data?.mime_type.startsWith('video/') && result.data.download_url ? { ...result.data, download_url: result.data.download_url } : undefined;

  return (
    <VStack gap={4}>
      <Grid columns={{ minWidth: 200 }} gap={4}>
        <Selector label="Video model" labelTooltip="The model that makes the clip. Each one has its own lengths, shapes, resolution and sound." width="100%" isDisabled={locked}
          value={model.model}
          options={list.items.map((m) => ({ value: m.model, label: `${m.label}${m.is_default ? ' · default' : ''}` }))}
          onChange={(id) => id && change({ model: id })}
          status={fieldError('model')} statusVariant="detached" />
        <Selector label="Length" labelTooltip="How long the clip runs. The lengths offered are the ones this model makes." width="100%" isDisabled={locked}
          value={String(v.seconds)}
          options={lengthsFor(model).map((s) => ({ value: String(s), label: `${s} seconds` }))}
          onChange={(s) => s && change({ seconds: Number(s) })}
          status={fieldError('length')} statusVariant="detached" />
        {/* A list with one choice is the model's own: shown, and locked. */}
        <Selector label="Shape" labelTooltip="The clip's shape. A model with one shape shows it locked." width="100%" isDisabled={locked || shapes.length < 2}
          value={v.shape}
          options={shapes.map((s) => ({ value: s, label: shapeLabel(s) }))}
          onChange={(s) => s && change({ shape: s })}
          status={fieldError('shape')} statusVariant="detached" />
        {/* No resolution is sent: each model makes one, so choosing a resolution chooses a model that makes it. */}
        <Selector label="Resolution" labelTooltip="Each model makes one resolution, so choosing a resolution chooses the model that makes it." width="100%" isDisabled={locked || resolutions.length < 2}
          value={model.resolution}
          options={resolutions.map((r) => ({ value: r, label: r }))}
          onChange={(r) => { const m = r ? modelForResolution(r, model, list.items) : undefined; if (m) change({ model: m.model }); }} />
        {/* Sound is one more input of the clip: a model without sound shows Silent, locked. */}
        <VStack gap={2}>
          <HStack gap={1} vAlign="center"><Text type="label">Sound</Text><InfoTip label="About Sound" text="Whether the clip has sound. A model without sound makes silent clips." /></HStack>
          <SegmentedControl label="Sound" layout="fill" value={v.sound ? 'on' : 'off'} onChange={(s) => change({ sound: s === 'on' })}
            isDisabled={locked || !offersSound(model)} disabledMessage={offersSound(model) ? undefined : 'This model makes silent videos.'}>
            <SegmentedControlItem value="on" label="On" icon={<Icon name="sound" />} />
            <SegmentedControlItem value="off" label="Off" icon={<Icon name="muted" />} />
          </SegmentedControl>
        </VStack>
      </Grid>
      {problem?.field === 'sound' && <Alert tone="blocked" title={problem.message} />}

      <HStack gap={3} vAlign="center" wrap="wrap" justify="between">
        <Text type="supporting" color="secondary">
          Estimated cost about <Text type="code" color="primary">{usd(cost)}</Text> · limit {usd(Number(list.max_cost_usd_per_clip))} a clip
        </Text>
        {/* Blue until a video is made, as "Generate image" is (Praneeth, 10 Dec 2026). */}
        <Button variant={eligible && job?.state !== 'SUCCEEDED' ? 'primary' : 'secondary'} icon="video" loading={starting} disabled={!eligible || locked || !request}
          onClick={() => request && onGenerate(request)}>
          Generate video
        </Button>
      </HStack>
      {tooDear && (
        <Alert tone="blocked" title="This clip costs more than the per-clip limit">
          {longest ? `Choose ${longest} seconds or less${v.sound ? ', or turn sound off' : ''}.` : 'Choose a shorter length or another model.'}
        </Alert>
      )}
      {!editing && eligibility.data && !eligibility.data.eligible && <Text type="supporting" color="secondary">{eligibility.data.message}</Text>}
      {editing && <Text type="supporting" color="secondary">Wait for the draft to save, then validate the brief before generating.</Text>}
      {problem?.field === 'brief' && <Alert tone="blocked" title={problem.message} />}

      {job && words && (
        <Alert tone={words.tone} title={words.title}
          action={canStop ? <Button variant="ghost" size="sm" loading={stopping} onClick={() => void onStop()}>Stop</Button> : undefined}>
          {job.state === 'FAILED' ? (job.failure_message ?? 'The video service reported a failure. Try again.') : words.detail}
        </Alert>
      )}
      {job && (
        <HStack gap={2} wrap="wrap">
          {job.duration_seconds != null && <Badge>{`${job.duration_seconds} seconds`}</Badge>}
          {job.aspect_ratio && <Badge>{shapeLabel(job.aspect_ratio)}</Badge>}
          {job.audio != null && <Badge>{job.audio ? 'With sound' : 'Silent'}</Badge>}
        </HStack>
      )}
      {video && (
        <ImageFrame ratio={videoFrameRatio(video.width_px / video.height_px)} fit="contain">
          {/* eslint-disable-next-line jsx-a11y/media-has-caption -- the API gives no captions file for a generated video yet */}
          <video src={video.download_url} controls preload="metadata" playsInline aria-label={`Generated video for version ${creative.version}`} />
        </ImageFrame>
      )}
      {video && job?.result_asset_id && onValidate && (
        <HStack>
          <Button variant="secondary" icon="shield" loading={validating} onClick={() => job.result_asset_id && onValidate(job.result_asset_id)}>Validate the video</Button>
        </HStack>
      )}
      {job?.state === 'SUCCEEDED' && !job.result_asset_id && (
        <Text type="supporting" color="secondary">The video service finished, but the API does not name the video yet.</Text>
      )}
    </VStack>
  );
}
