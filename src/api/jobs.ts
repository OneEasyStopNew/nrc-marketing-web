import { z } from 'zod';
import { exhaustive } from '@/lib/exhaustive';
import { ApiError } from './errors';
import { http, requestWithMeta } from './http';
import * as S from './schemas.gen';

/**
 * Image generation jobs (D3), per contracts/openapi.json. POST /creative-jobs
 * starts one for a validated version; GET /jobs/{id} is polled until it ends.
 * A job's state says how the work is going; it says nothing about validation
 * or approval of the image it produced.
 */

/** JobRead as this app reads it (see JobReadChecked below): `stage` stays open text. */
export type Job = z.infer<typeof JobReadChecked>;
export type JobAccepted = S.JobAccepted;
export type JobState = Job['state'];

/**
 * Where a job is inside its state, in pipeline order. Mirrors the backend's
 * JobStage (app/models/enums.py). The contract lists them, but a stage this
 * build does not know must never break the page, so `stage` is read as text.
 */
export const JOB_STAGES = [
  'submitting',
  'retry_wait',
  'reconcile',
  'waiting_provider',
  'output_ready',
  'fetching_output',
  'stored',
] as const;
export type JobStage = (typeof JOB_STAGES)[number];
export const isJobStage = (s: string | null | undefined): s is JobStage => JOB_STAGES.some((known) => known === s);

/**
 * The job will not change any more; stop polling. Matches the backend's
 * TERMINAL_STATES (app/services/jobs.py): UNKNOWN and NEEDS_REVIEW are not
 * here, because reconciliation or a person can still settle them.
 */
const DONE: readonly JobState[] = ['SUCCEEDED', 'FAILED', 'CANCELLED'];
export const isJobDone = (state: JobState): boolean => DONE.includes(state);

/** Waiting on reconciliation or a person: not progressing by itself, and Generate stays off. */
export const isJobUnsettled = (state: JobState): boolean => state === 'UNKNOWN' || state === 'NEEDS_REVIEW';

/** Query keys for jobs: tenant-scoped, and the only place they are written. */
export const jobKeys = {
  detail: (tenantId: string, jobId: string | undefined) => ['job', tenantId, jobId] as const,
};

/** A new key per intended generation; the same key when retrying the same request, so a retry never starts a second one. */
export const newJobKey = (): string => `generate_${crypto.randomUUID().replace(/-/g, '')}`;

/**
 * How long one request waits for an answer. Past it the answer counts as lost:
 * http.ts reports a timeout as a network failure, so retrying resends the same
 * Idempotency-Key and cannot start a second job.
 */
export const JOB_START_TIMEOUT_MS = 15_000;
export const JOB_READ_TIMEOUT_MS = 15_000;

const withTimeout = (ms: number, signal?: AbortSignal): AbortSignal =>
  signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Job ids go into a path; the API only issues UUIDs, and anything else could point elsewhere (`..` survives encoding). */
export const isUuid = (s: string): boolean => UUID.test(s);

// Checks the generated schemas can't express: the contract's `format: uuid` is
// not in schemas.gen.ts, and a state this build doesn't know must read as
// UNKNOWN ("being confirmed") instead of failing the whole answer. A stage this
// build doesn't know is kept as sent: jobProgress() falls back to the state's step.
// `kind` stays open text: Firoz's NRC-10 adds video_generation, and a kind this build does not
// know must not fail the whole job.
const JobId = z.string().refine(isUuid, { message: 'Expected a UUID' });
const State = S.ExecutionState.catch('UNKNOWN');
// The clip's options (Firoz's API PR #108, not merged): null on image jobs, absent on today's API.
const JobReadChecked = S.JobRead.extend({
  job_id: JobId, kind: z.string(), state: State, stage: z.string().nullable(),
  duration_seconds: z.number().int().nullable().optional(),
  audio: z.boolean().nullable().optional(),
  aspect_ratio: z.string().nullable().optional(),
});
const JobAcceptedChecked = S.JobAccepted.extend({ job_id: JobId, state: State });

/**
 * The image model (NRC-21). Only the model is sent: POST /creative-jobs refuses image_text, the
 * backend reads the words on the image from the saved version (Firoz, 4 Dec 2026).
 */
export interface ImageChoice {
  model?: string;
}

/**
 * A video clip (NRC-10, Firoz's API PR #108, not merged): length and shape are required, model
 * and sound are optional (omitted means the list's default model, without sound).
 */
export interface VideoChoice {
  model?: string;
  duration_seconds: number;
  aspect_ratio: string;
  audio?: boolean;
}

/** True for a video request: it carries a length. */
export const isVideoChoice = (c: ImageChoice | VideoChoice | undefined): c is VideoChoice =>
  !!c && 'duration_seconds' in c;

/** The job made a video (NRC-10); every other kind is read as an image job. */
export const isVideoJob = (job: Pick<Job, 'kind'> | undefined): boolean => job?.kind === 'video_generation';

export const jobsApi = {
  /**
   * Only from an explicit "Generate image" action, for a version whose brief
   * passed. `signal` lets the page drop the answer once the user has left.
   */
  startImage: async (creativeId: string, creativeVersion: number, idempotencyKey: string, signal?: AbortSignal, choice?: ImageChoice): Promise<JobAccepted> =>
    (
      await requestWithMeta('POST', '/creative-jobs', JobAcceptedChecked, {
        idempotencyKey,
        signal: withTimeout(JOB_START_TIMEOUT_MS, signal),
        // `model` is left out when not chosen: omitted means the default model.
        body: {
          creative_id: creativeId, creative_version: creativeVersion, kind: 'image_generation',
          ...(choice?.model ? { model: choice.model } : {}),
        },
      })
    ).data,

  /**
   * Only from an explicit "Generate video" action, for a version whose brief passed (NRC-10).
   * Sound is sent only when asked for: omitted means a silent clip.
   */
  startVideo: async (creativeId: string, creativeVersion: number, idempotencyKey: string, choice: VideoChoice, signal?: AbortSignal): Promise<JobAccepted> =>
    (
      await requestWithMeta('POST', '/creative-jobs', JobAcceptedChecked, {
        idempotencyKey,
        signal: withTimeout(JOB_START_TIMEOUT_MS, signal),
        body: {
          creative_id: creativeId, creative_version: creativeVersion, kind: 'video_generation',
          duration_seconds: choice.duration_seconds, aspect_ratio: choice.aspect_ratio,
          ...(choice.model ? { model: choice.model } : {}),
          ...(choice.audio ? { audio: true } : {}),
        },
      })
    ).data,

  get: async (jobId: string, signal?: AbortSignal): Promise<Job> => {
    // Answered like the API would, without a request: a malformed id names no job.
    if (!isUuid(jobId)) throw new ApiError(404);
    return http.get(`/jobs/${encodeURIComponent(jobId)}`, JobReadChecked, { signal: withTimeout(JOB_READ_TIMEOUT_MS, signal) });
  },

  /**
   * Asks the backend to stop a job (NRC-6). It answers with the job, usually
   * CANCEL_REQUESTED: the worker stops it and settles credits, so the job is
   * polled until CANCELLED. Repeating it is harmless. Stopping the spinner is
   * not cancelling: only this call is.
   */
  cancel: async (jobId: string, signal?: AbortSignal): Promise<Job> => {
    if (!isUuid(jobId)) throw new ApiError(404);
    return http.post(`/jobs/${encodeURIComponent(jobId)}/cancel`, JobReadChecked, undefined, { signal: withTimeout(JOB_READ_TIMEOUT_MS, signal) });
  },
};

/** Still working and not yet asked to stop: the only states a Stop button is offered for. */
export const isJobStoppable = (state: JobState): boolean => state === 'QUEUED' || state === 'RUNNING' || state === 'WAITING_PROVIDER';

/** Why a stop request was not accepted, in plain words. */
export function cancelProblem(e: ApiError): { title: string; detail?: string } {
  if (e.code === 'JOB_NOT_CANCELLABLE') return { title: 'It finished before it could be stopped', detail: 'The result is shown on the page.' };
  if (e.kind === 'not_implemented') return { title: 'Stopping is not available here', detail: 'This environment cannot stop a generation. It will finish by itself.' };
  if (e.retryable) return { title: 'Could not stop it yet', detail: 'The job is busy. Try again in a moment.' };
  return { title: 'Could not stop the generation', detail: e.message };
}

/** The steps a job goes through, as the backend reports them. Progress counts known steps only: no time estimate. */
export const JOB_STEPS = ['Queued', 'Sending to the image service', 'Image service working', 'Saving the image', 'Image saved'] as const;
/** The same steps in one or two words, for the labels under the step bar. */
export const JOB_STEP_SHORT = ['Queued', 'Sending', 'Generating', 'Saving', 'Saved'] as const;

export interface JobProgress {
  /** Index into JOB_STEPS of the step in progress (or reached, when done). */
  step: number;
  /** What is happening now, in plain words. */
  label: string;
  /**
   * What the server is doing in this step, in one sentence. It follows the
   * stage the backend reports (NRC-6 JobStage) and never guesses a time.
   */
  detail: string;
}

function stageProgress(stage: JobStage): JobProgress {
  switch (stage) {
    case 'submitting':
      return { step: 1, label: 'Sending the brief to the image service', detail: 'The server is turning your validated brief into the image prompt and sending it, with the chosen model, to the image service.' };
    case 'retry_wait':
      return { step: 1, label: 'The image service was busy; trying again with the same request', detail: 'The server will send the same request again shortly, so you are not charged twice.' };
    case 'reconcile':
      return { step: 2, label: 'Confirming with the image service', detail: 'The answer was unclear, so the server is asking the image service whether the picture was made, using the same request.' };
    case 'waiting_provider':
      return { step: 2, label: 'The image is being generated', detail: 'The image service has the prompt and is drawing the picture. The server checks on it until it is done.' };
    case 'output_ready':
      return { step: 3, label: 'Saving the image', detail: 'The image service has finished. The server is about to collect the picture.' };
    case 'fetching_output':
      return { step: 3, label: 'Saving the image', detail: 'The server is downloading the picture from the image service and storing it with this draft version.' };
    case 'stored':
      return { step: 3, label: 'Saving the image', detail: 'The picture is stored. The server is finishing the job.' };
    default:
      return exhaustive(stage, { step: 1, label: 'Working on the image', detail: 'The server is working on the image.' });
  }
}

/** State plus backend stage → step. An unknown stage keeps the state's own step and never jumps ahead. */
export function jobProgress(job: Pick<Job, 'state' | 'stage'>): JobProgress {
  const running = (fallback: JobProgress): JobProgress => (isJobStage(job.stage) ? stageProgress(job.stage) : fallback);
  switch (job.state) {
    case 'QUEUED':
      return { step: 0, label: 'Waiting to start', detail: 'Your validated brief is in the queue. The server starts it as soon as a generation slot is free.' };
    case 'RUNNING':
      return running(stageProgress('submitting'));
    case 'WAITING_PROVIDER':
      return running(stageProgress('waiting_provider'));
    case 'SUCCEEDED':
      return { step: 4, label: 'The image is saved', detail: 'The picture is saved with this draft version. It still needs its final validation.' };
    case 'UNKNOWN':
      return { step: 2, label: 'Confirming with the image service', detail: 'The server is checking with the image service whether the picture was made.' };
    case 'NEEDS_REVIEW':
      return { step: 2, label: 'A person is reviewing this generation', detail: 'The answer from the image service could not be settled automatically.' };
    case 'CANCEL_REQUESTED':
      return { step: 0, label: 'Stop requested, waiting for confirmation', detail: 'The server has asked the image service to stop and is waiting for it to confirm. If the picture was already finished, it is shown instead.' };
    case 'CANCELLED':
      return { step: 0, label: 'Stopped', detail: 'The generation was stopped and no image was saved.' };
    case 'FAILED':
      return { step: 0, label: 'Not made', detail: 'The image could not be generated.' };
    default:
      return exhaustive(job.state, { step: 0, label: 'Being confirmed', detail: 'The server is confirming where the job is.' });
  }
}

/** Plain-language reason for a failed job: known backend codes first, then the server's own message. */
export function failureText(code: string | null | undefined, message: string | null | undefined): string {
  switch (code) {
    case 'content_rejected':
      return 'The image service refused this brief under its content rules. Revise the brief, validate it again, then generate.';
    case 'provider_failed':
      return 'The image service could not make the image. You were not charged for it. Try again, or revise the brief.';
    case 'PROVIDER_INSUFFICIENT_BALANCE':
      return 'The image service account is out of credit. Ask an administrator to top it up.';
    case 'PROVIDER_REJECTED':
      return 'The image service did not accept the request. Ask an administrator to check the generation settings.';
    case 'PROVIDER_NOT_CONFIGURED':
    case 'PROVIDER_CONFIG':
      return 'Image generation is not set up for this organisation. Ask an administrator.';
    case 'PROVIDER_OUTPUT_INVALID':
      return 'The image that came back could not be used. Try again.';
    default:
      return message ?? 'The image service reported a failure. Try again, or ask an administrator if it keeps happening.';
  }
}
