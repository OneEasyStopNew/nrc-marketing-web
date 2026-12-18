import { useEffect, useRef, useState } from 'react';
import { skipToken, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { z } from 'zod';
import { useSession } from '@/auth/AuthProvider';
import { useAsset, useDraftExport, type Asset } from '@/api/assets';
import { creativesApi, currentValidation, currentVideoValidation, latestValidation, type Creative, type GenerationEligibility, type ValidationKind, type ValidationRunSummary } from '@/api/creatives';
import { isApiError } from '@/api/errors';
import { cancelProblem, isJobDone, isJobStoppable, isJobUnsettled, isUuid, isVideoChoice, isVideoJob, jobKeys, jobsApi, newJobKey, type ImageChoice, type Job, type VideoChoice } from '@/api/jobs';
import { videoRequestProblemOf, type VideoRequestProblem } from '@/api/videoModels';
import { requestProblemOf, type RequestProblem } from '@/api/generationModels';
import { isInProgress } from '@/api/validations';
import { useToast } from '@/components/ui/Toast';
import { useT } from '@/context/LanguageContext';
import type { Tx } from './tx';
import { knownRuns } from '@/pages/validation/knownRuns';
import { useValidationRun } from '@/pages/validation/useValidation';
import { commandAfterProblem, commandFor, jobPollDelay, jobPollingExpired, startProblem, UNEXPECTED_PROBLEM, type PendingCommand } from './generationRules';

/** Eligibility query keys: both the query and the refusal that re-reads it use these. */
const eligibilityKeys = {
  creative: (tenantId: string, creativeId: string | undefined) => ['eligibility', tenantId, creativeId] as const,
  version: (tenantId: string, creativeId: string | undefined, version: number | undefined) =>
    [...eligibilityKeys.creative(tenantId, creativeId), version] as const,
};

/* ---------- The three checks of a draft version ---------- */

export interface CheckView {
  /** One of the draft's parts, or `video` for the check of its generated clip. */
  kind: ValidationKind | 'video';
  label: string;
  variant: 'neutral' | 'done' | 'blocked' | 'waiting' | 'brand';
  text: string;
  note?: string;
  /** The run to open for the evidence, when one is known. */
  runId?: string;
  /** The draft version that run checked. */
  runVersion?: number;
  inProgress: boolean;
}

const LABEL: Record<CheckView['kind'], string> = { brief: 'Brief', image_text: 'Text on the image', text: 'Caption', image: 'Image', video: 'Video' };

type RunView = Pick<ValidationRunSummary, 'validation_run_id' | 'creative_version' | 'state' | 'outcome'>;

function view(t: Tx, kind: CheckView['kind'], current: RunView | undefined, older: RunView | undefined, editing: boolean, eligibility?: GenerationEligibility): CheckView {
  const base = { kind, label: t(LABEL[kind]) };
  if (editing && (current || older)) {
    return { ...base, variant: 'waiting', text: t('Out of date'), note: kind === 'brief' ? t('The brief changed after the last validation.') : t('The draft changed after the last check.'), inProgress: false };
  }
  if (!current) {
    if (older) return { ...base, variant: 'waiting', text: t('Out of date'), note: kind === 'brief' ? t('Last validated version {n}.', { n: older.creative_version }) : t('Last checked version {n}.', { n: older.creative_version }), runId: older.validation_run_id, inProgress: false };
    // No run known in this browser: for the brief, the server still says how its last check went.
    if (kind === 'brief' && !editing && eligibility) {
      if (eligibility.reason === 'ELIGIBLE') return { ...base, variant: 'done', text: t('Passed the assessed checks'), note: t('For version {n}.', { n: eligibility.creative_version }), runId: eligibility.validation_run_id ?? undefined, inProgress: false };
      if (eligibility.reason === 'VALIDATION_FAILED') return { ...base, variant: 'blocked', text: t('Failed'), note: t('For version {n}.', { n: eligibility.creative_version }), inProgress: false };
      if (eligibility.reason === 'NEEDS_REVIEW') return { ...base, variant: 'waiting', text: t('Needs review'), note: t('For version {n}.', { n: eligibility.creative_version }), inProgress: false };
    }
    return { ...base, variant: 'neutral', text: t(kind === 'brief' ? 'Not validated' : 'Not checked'), inProgress: false };
  }
  const at = { runId: current.validation_run_id, note: t('For version {n}.', { n: current.creative_version }) };
  if (isInProgress(current.state)) return { ...base, variant: 'brand', text: t('Checking'), runId: current.validation_run_id, inProgress: true };
  if (current.state === 'SUCCEEDED' || current.state === 'NEEDS_REVIEW') {
    if (current.outcome === 'PASS') return { ...base, ...at, variant: 'done', text: t('Passed the assessed checks'), inProgress: false };
    if (current.outcome === 'FAIL') return { ...base, ...at, variant: 'blocked', text: t('Failed'), inProgress: false };
    if (current.outcome === 'NEEDS_REVIEW') return { ...base, ...at, variant: 'waiting', text: t('Needs review'), inProgress: false };
  }
  return { ...base, variant: 'blocked', text: t('Could not finish'), note: t('Run the check again.'), runId: current.validation_run_id, inProgress: false };
}

/**
 * What is known about the brief, caption and image checks of the current
 * version. The draft's own `validation_runs` win when the API lists them;
 * otherwise the runs started in this tab are read back from the API.
 */
/** The checks of the current version and whether the image may be generated. */
export interface DraftChecks {
  checks: CheckView[];
  eligibility: UseQueryResult<GenerationEligibility>;
}

export function useDraftChecks(creative: Creative | undefined, editing: boolean, assetId: string | null, videoAssetId: string | null = null): DraftChecks {
  const t = useT();
  const { context } = useSession();
  const tenantId = context.tenant.tenant_id;
  const refs = creative ? knownRuns(tenantId, creative.id) : [];
  const refFor = (kind: ValidationKind) => (creative && !currentValidation(creative, kind)
    ? refs.find((r) => r.kind === kind && r.version === creative.version && (kind !== 'image' || r.asset_id === assetId))
    : undefined);
  const olderRef = (kind: ValidationKind) => (creative ? refs.find((r) => r.kind === kind && r.version < creative.version) : undefined);

  const brief = useValidationRun(refFor('brief')?.id);
  const text = useValidationRun(refFor('text')?.id);
  const imageText = useValidationRun(refFor('image_text')?.id);
  const image = useValidationRun(refFor('image')?.id);
  // The check of the draft's own clip: listed by the API once its run is stored, and followed from
  // the run this tab started until then (a queued check has no stored run yet).
  const videoFromApi = creative && videoAssetId ? currentVideoValidation(creative, videoAssetId) : undefined;
  const videoRef = creative && videoAssetId && !videoFromApi
    ? refs.find((r) => r.kind === 'video' && r.version === creative.version && r.asset_id === videoAssetId)
    : undefined;
  const video = useValidationRun(videoRef?.id);

  const eligibility = useQuery({
    queryKey: eligibilityKeys.version(tenantId, creative?.id, creative?.version),
    // skipToken instead of `creative!` (JS-13): no draft yet means nothing to ask.
    queryFn: creative ? ({ signal }) => creativesApi.generationEligibility(creative.id, signal) : skipToken,
    enabled: !editing,
    staleTime: 0,
    retry: false,
  });
  // A brief check that just finished changes whether the image may be generated.
  const briefState = brief.data?.state;
  useEffect(() => {
    if (briefState && !isInProgress(briefState)) void eligibility.refetch();
  }, [briefState]); // eslint-disable-line react-hooks/exhaustive-deps

  const checks: CheckView[] = creative
    // In the order the checklist shows them; the words on the image are listed only when the version has them.
    ? (['brief', 'image_text', 'text', 'image'] as const).filter((kind) => kind !== 'image_text' || !!creative.image_text?.trim()).map((kind) => {
        const fromApi = currentValidation(creative, kind);
        const run = { brief, image_text: imageText, text, image }[kind].data;
        // These ids were remembered for the draft's own parts, so a video check (NRC-9) is never one of them.
        const fetched = run && run.input_kind !== 'video' ? { ...run, input_kind: run.input_kind } : undefined;
        const older = fromApi ? undefined : latestValidation(creative, kind) ?? (() => {
          const o = olderRef(kind);
          return o ? { validation_run_id: o.id, input_kind: kind, creative_version: o.version, state: 'SUCCEEDED' as const, outcome: null, is_current: false, evaluated_at: null } : undefined;
        })();
        return { ...view(t, kind, fromApi ?? fetched, older, editing, eligibility.data), runVersion: (fromApi ?? fetched ?? older)?.creative_version };
      })
    : [];
  // A version whose file is a clip has a Video check in place of the Image one (and no words on a picture).
  if (creative && videoAssetId) {
    const run = videoFromApi ?? video.data;
    const row = { ...view(t, 'video', run, undefined, editing), runVersion: run?.creative_version };
    return { checks: [...checks.filter((c) => c.kind !== 'image' && c.kind !== 'image_text'), row], eligibility };
  }

  return { checks, eligibility };
}

/* ---------- The image of a draft version, and generating it ---------- */

const jobKey = (tenantId: string, creativeId: string) => `nrc.job.${tenantId}.${creativeId}`;
// The stored id goes into a path, so it must be a UUID like the API issues (JS-58).
// Also what the job was started with, for the step header: the model id and whether words go in the
// picture. Never the words themselves: they stay out of browser storage.
const JobRefSchema = z.object({
  job_id: z.string().refine(isUuid),
  version: z.number().int(),
  model: z.string().max(100).optional(),
  text: z.boolean().optional(),
});
type JobRef = z.infer<typeof JobRefSchema>;

/** The job this tab started for a draft, if a valid one is stored (JS-14, JS-59). */
const readJob = (k: string): JobRef | null => {
  try {
    const parsed = JobRefSchema.safeParse(JSON.parse(sessionStorage.getItem(k) ?? 'null'));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

/** The image of the current version and the Generate action. */
export interface Generation {
  /** The job for the current version, if this tab started one. */
  job: Job | undefined;
  /** What that job was started with, when model choice was used: the model id and whether words go in the picture. */
  startedWith: { model: string; text: boolean } | null;
  /** The job is still working (queued, running, waiting on the provider, stopping). */
  active: boolean;
  /** The job waits on reconciliation or a person (UNKNOWN, NEEDS_REVIEW): Generate stays off. */
  unsettled: boolean;
  /** Automatic checking stopped for an unfinished job that is past the polling window. */
  pollingStopped: boolean;
  /** Reads the job once, on demand. Never starts a job. */
  checkAgain: () => void;
  /** A read of the job is in flight. */
  checking: boolean;
  starting: boolean;
  /** Starts a job; choice is the model and image text (NRC-21), left out when not chosen, or a video clip (NRC-10). */
  start: (choice?: ImageChoice | VideoChoice) => Promise<void>;
  /** Why the last start was refused, tied to the field it is about (422 GENERATION_REQUEST_INVALID). */
  requestProblem: RequestProblem | null;
  /** Why the last video start was refused, tied to the input it is about (NRC-10). */
  videoProblem: VideoRequestProblem | null;
  clearRequestProblem: () => void;
  /** Asks the backend to stop the running job (NRC-21). Only offered while `canStop`. */
  stop: () => Promise<void>;
  stopping: boolean;
  /** The job is still working and has not been asked to stop yet. */
  canStop: boolean;
  /** The image of the current version; null when its file is a video. */
  assetId: string | null;
  /** The generated clip of the current version (NRC-10), when its newest file is a video. */
  videoAssetId: string | null;
  asset: UseQueryResult<Asset>;
  /** True until it is known whether the current version has an image. */
  imagePending: boolean;
}

/**
 * The image that belongs to the current version, and the Generate action.
 *
 * - The image comes from the draft itself when the API names it there, else
 *   from the job this tab started, else from the review package of the
 *   current version.
 * - The job id is kept for this tab, so a reload follows the same job instead
 *   of starting (and paying for) another one. Polling never starts a job.
 */
export function useGeneration(creative: Creative | undefined): Generation {
  const t = useT();
  const { context } = useSession();
  const { toast } = useToast();
  const qc = useQueryClient();
  const tenantId = context.tenant.tenant_id;
  const storeKey = creative ? jobKey(tenantId, creative.id) : '';
  const [ref, setRef] = useState<JobRef | null>(() => (storeKey ? readJob(storeKey) : null));
  const [starting, setStarting] = useState(false);
  const [requestProblem, setRequestProblem] = useState<RequestProblem | null>(null);
  const [videoProblem, setVideoProblem] = useState<VideoRequestProblem | null>(null);
  const [stopping, setStopping] = useState(false);
  /** Same key while the same request is retried; a new one for a new generation. */
  const pending = useRef<PendingCommand | null>(null);
  // Set synchronously, so a second click in the same frame is ignored before React re-renders.
  const inFlight = useRef(false);
  // Aborted when the page goes away, so a late answer changes nothing.
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const jobId = ref?.job_id;
  const jobQ = useQuery({
    queryKey: jobKeys.detail(tenantId, jobId),
    // skipToken: no stored job means nothing to read, and no `ref!` to trust (JS-13).
    queryFn: jobId ? ({ signal }) => jobsApi.get(jobId, signal) : skipToken,
    refetchInterval: (q) => {
      const j = q.state.data;
      if (!j || q.state.error) return false;
      return jobPollDelay(j, q.state.dataUpdateCount, q.state.dataUpdatedAt);
    },
    staleTime: 0,
    retry: (count, e) => !(isApiError(e) && !e.retryable) && count < 2,
  });
  // A job from an earlier visit that the API no longer knows (it restarted): forget it.
  const jobGone = isApiError(jobQ.error) && jobQ.error.kind === 'not_found';
  const job: Job | undefined = jobGone ? undefined : jobQ.data;
  const forCurrent = !!job && !!creative && job.creative_version === creative.version;
  const active = forCurrent && !isJobDone(job.state) && !isJobUnsettled(job.state);
  const unsettled = forCurrent && isJobUnsettled(job.state);
  const pollingStopped = forCurrent && jobPollingExpired(job, jobQ.dataUpdatedAt);

  const pkg = useDraftExport(creative && !creative.asset_id ? creative.id : undefined, creative?.version);
  // A video job's clip is not the post's image (posts are image formats until the API says how a
  // video joins a post), so only an image job's result becomes the version's image.
  const fileId = creative?.asset_id
    ?? (forCurrent && job.state === 'SUCCEEDED' && !isVideoJob(job) ? job.result_asset_id : null)
    ?? pkg.data?.image.asset_id
    ?? null;
  const file = useAsset(fileId);
  // The newest file of a version can be a generated clip (NRC-10): the API names it in asset_id
  // like an image. It is the version's video then, never its image, so the image step, the image
  // check and the image preview are not given it.
  const fileIsVideo = !!fileId && !!file.data?.mime_type.startsWith('video/');
  // A clip this tab has just made is newer than the file the draft named when it was read (the
  // draft is not read again when a job ends). It is the version's video from then on, so the
  // check and the preview follow the clip on screen, not the one before it. A stored job that
  // ended before the named file was made is older (another tab generated since) and changes nothing.
  const clipJob = forCurrent && job.state === 'SUCCEEDED' && isVideoJob(job) ? job : undefined;
  const jobClipId = clipJob?.result_asset_id ?? null;
  const fileMadeAt = file.data ? Date.parse(file.data.created_at) : NaN;
  const jobEndedAt = clipJob?.completed_at ? Date.parse(clipJob.completed_at) : NaN;
  const jobClipIsNewest = !!jobClipId && jobClipId !== fileId
    && (!fileId || !(fileMadeAt > jobEndedAt));
  const assetId = fileIsVideo || jobClipIsNewest ? null : fileId;
  const videoAssetId = jobClipIsNewest ? jobClipId : fileIsVideo ? fileId : null;
  // What the image step draws: the image of the version, never a clip.
  const asset = useAsset(assetId ?? fileId);

  const succeeded = forCurrent && job.state === 'SUCCEEDED';
  const creativeId = creative?.id;
  useEffect(() => {
    if (!succeeded) return;
    void qc.invalidateQueries({ queryKey: ['draft-export', tenantId, creativeId] });
  }, [succeeded, qc, tenantId, creativeId]);

  /**
   * Starts a job for the current version. One Idempotency-Key per intended
   * command: after a lost answer, a timeout or a temporary failure the next
   * Generate resends the same key, so the backend answers with the job it may
   * already have made instead of starting (and charging for) a second one.
   */
  const start = async (choice?: ImageChoice | VideoChoice) => {
    if (!creative || inFlight.current || active || unsettled) return;
    setRequestProblem(null);
    setVideoProblem(null);
    inFlight.current = true;
    const ctrl = new AbortController();
    request.current = ctrl;
    // A different model is a different request, so it gets its own key (the words are part of the version).
    // A video's length, shape and sound are part of its request too.
    const video = isVideoChoice(choice) ? `:video:${choice.duration_seconds}:${choice.aspect_ratio}:${choice.audio ? 'sound' : 'silent'}` : '';
    const command = commandFor(pending.current, `${creative.id}:${creative.version}:${choice?.model ?? ''}${video}`, newJobKey);
    pending.current = command;
    setStarting(true);
    try {
      const accepted = isVideoChoice(choice)
        ? await jobsApi.startVideo(creative.id, creative.version, command.key, choice, ctrl.signal)
        : await jobsApi.startImage(creative.id, creative.version, command.key, ctrl.signal, choice);
      if (ctrl.signal.aborted) return;
      pending.current = null;
      const next: JobRef = { job_id: accepted.job_id, version: creative.version, ...(choice?.model && !isVideoChoice(choice) ? { model: choice.model, text: !!creative.image_text?.trim() } : {}) };
      try {
        sessionStorage.setItem(storeKey, JSON.stringify(next));
      } catch {
        // Storage blocked: the job still runs; only a reload loses track of it.
      }
      setRef(next);
    } catch (e: unknown) {
      if (ctrl.signal.aborted) return; // The user left; nothing to show.
      // A refused model, image text or brief length is shown next to its field, not as a toast.
      const videoField = isVideoChoice(choice) ? videoRequestProblemOf(e, t) : null;
      if (videoField) { pending.current = null; setVideoProblem(videoField); return; }
      const field = isVideoChoice(choice) ? null : requestProblemOf(e, t);
      if (field) { pending.current = null; setRequestProblem(field); return; }
      const p = isApiError(e) ? startProblem(e) : UNEXPECTED_PROBLEM;
      pending.current = commandAfterProblem(command, p);
      toast(t(p.title), p.sameCommand ? 'waiting' : 'blocked', t(p.detail));
      if (p.recheckEligibility) void qc.invalidateQueries({ queryKey: eligibilityKeys.creative(tenantId, creative.id) });
    } finally {
      inFlight.current = false;
      if (!ctrl.signal.aborted) setStarting(false);
    }
  };

  /**
   * Asks the backend to stop the job. The answer (usually CANCEL_REQUESTED)
   * replaces the cached job, and polling carries on until the backend confirms
   * CANCELLED. A job that finished first is read again so its result shows.
   */
  const canStop = active && isJobStoppable(job.state);
  const stop = async () => {
    if (!jobId || !canStop || stopping) return;
    setStopping(true);
    try {
      qc.setQueryData(jobKeys.detail(tenantId, jobId), await jobsApi.cancel(jobId));
    } catch (e: unknown) {
      const p = isApiError(e) ? cancelProblem(e) : { title: 'Could not stop the generation', detail: 'Try again in a moment.' };
      toast(t(p.title), isApiError(e) && e.code === 'JOB_NOT_CANCELLABLE' ? 'info' : 'blocked', p.detail && t(p.detail));
      void jobQ.refetch();
    } finally {
      setStopping(false);
    }
  };

  return {
    /** The job for the current version, if this tab started one. */
    job: forCurrent ? job : undefined,
    startedWith: forCurrent && ref?.model ? { model: ref.model, text: !!ref.text } : null,
    active,
    unsettled,
    pollingStopped,
    checkAgain: () => void jobQ.refetch(),
    checking: jobQ.isFetching,
    starting,
    start,
    requestProblem,
    videoProblem,
    clearRequestProblem: () => { setRequestProblem(null); setVideoProblem(null); },
    stop,
    stopping,
    canStop,
    assetId,
    videoAssetId,
    asset,
    /** True until it is known whether the current version has an image. */
    imagePending: !!creative && !creative.asset_id && !fileId && pkg.isPending,
  };
}
