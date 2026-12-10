import { afterEach, describe, expect, it, vi } from 'vitest';
import fixture from './__fixtures__/videoModels.nrc10.json';
import { ApiError } from './errors';
import { configureHttp } from './http';
import { isVideoChoice, isVideoJob, jobsApi } from './jobs';
import { VideoModelList, videoModelsApi, videoRequestProblemOf } from './videoModels';

/** NRC-10 on Firoz's API PR #108 (not merged): its own contracts/examples/video-models.json, copied byte for byte. */
const LIST = fixture.video_models.body;
const JOB_ID = '3f2b8c1e-4a5d-4e6f-8a7b-9c0d1e2f3a4b';

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const invalid = (details: Record<string, unknown>) => new ApiError(422, { code: 'GENERATION_REQUEST_INVALID', message: 'The generation request is not valid.', details });

afterEach(() => {
  configureHttp({ fetch: (...args) => fetch(...args) });
  vi.restoreAllMocks();
});

describe('GET /video-models (PR #108 sample)', () => {
  it('reads the sample list as it is', async () => {
    const f = vi.fn((_url: RequestInfo | URL, _init?: RequestInit) => Promise.resolve(json(200, LIST)));
    configureHttp({ fetch: f });
    const list = await videoModelsApi.list();
    expect(list.max_cost_usd_per_clip).toBe('2.50');
    expect(list.items.map((m) => m.label)).toEqual(['Kling 3.0 Std', 'Wan 2.6', 'Kling 2.6 Pro']);
    expect(f.mock.calls[0]?.[0]).toSatisfy((u: RequestInfo | URL) => (u instanceof Request ? u.url : u instanceof URL ? u.href : u).includes('/video-models'));
  });

  it('reads an audio value this build does not know as no sound', () => {
    const first = LIST.items[0];
    const parsed = VideoModelList.parse({ ...LIST, items: [{ ...first, audio: 'always' }] });
    expect(parsed.items[0]?.audio).toBe('none');
  });
});

describe('POST /creative-jobs for a video', () => {
  it('sends kind video_generation with length and shape, and the model and sound only when chosen', async () => {
    const f = vi.fn((_url: RequestInfo | URL, _init?: RequestInit) => Promise.resolve(json(202, { job_id: JOB_ID, state: 'QUEUED' })));
    configureHttp({ fetch: f });
    await jobsApi.startVideo('cr-1', 2, 'generate_abcdef12', { duration_seconds: 5, aspect_ratio: '9:16' });
    await jobsApi.startVideo('cr-1', 2, 'generate_abcdef13', { model: 'wan/v2.6/text-to-video', duration_seconds: 10, aspect_ratio: '1:1', audio: true });
    const bodies = f.mock.calls.map((c) => JSON.parse(c[1]?.body as string) as unknown);
    expect(bodies[0]).toEqual({ creative_id: 'cr-1', creative_version: 2, kind: 'video_generation', duration_seconds: 5, aspect_ratio: '9:16' });
    expect(bodies[1]).toEqual({ creative_id: 'cr-1', creative_version: 2, kind: 'video_generation', duration_seconds: 10, aspect_ratio: '1:1', model: 'wan/v2.6/text-to-video', audio: true });
  });

  it('reads the clip options on a video job, and keeps image jobs without them', async () => {
    const base = {
      job_id: JOB_ID, creative_id: 'cr-1', creative_version: 2, state: 'SUCCEEDED', stage: 'stored', provider_request_id: null,
      failure_code: null, failure_message: null, result_asset_id: null, created_at: '2026-12-10T09:00:00Z', updated_at: '2026-12-10T09:01:00Z', completed_at: '2026-12-10T09:01:00Z',
    };
    configureHttp({ fetch: vi.fn(() => Promise.resolve(json(200, { ...base, kind: 'video_generation', duration_seconds: 5, audio: false, aspect_ratio: '9:16' }))) });
    const video = await jobsApi.get(JOB_ID);
    expect(isVideoJob(video)).toBe(true);
    expect([video.duration_seconds, video.audio, video.aspect_ratio]).toEqual([5, false, '9:16']);
    configureHttp({ fetch: vi.fn(() => Promise.resolve(json(200, { ...base, kind: 'image_generation' }))) });
    const image = await jobsApi.get(JOB_ID);
    expect(isVideoJob(image)).toBe(false);
    expect(image.duration_seconds).toBeUndefined();
  });

  it('tells a video request from an image one', () => {
    expect(isVideoChoice({ duration_seconds: 5, aspect_ratio: '1:1' })).toBe(true);
    expect(isVideoChoice({ model: 'x' })).toBe(false);
    expect(isVideoChoice(undefined)).toBe(false);
  });
});

describe('videoRequestProblemOf (PR #108 check_options reasons)', () => {
  it('ties each refusal to its input', () => {
    expect(videoRequestProblemOf(invalid({ reason: 'VIDEO_OPTION_MISSING', field: 'aspect_ratio' }))?.field).toBe('shape');
    expect(videoRequestProblemOf(invalid({ reason: 'VIDEO_OPTION_MISSING', field: 'duration_seconds' }))?.field).toBe('length');
    expect(videoRequestProblemOf(invalid({ reason: 'DURATION_NOT_ALLOWED', allowed_seconds: [5, 10] }))).toEqual({
      field: 'length', message: 'This model does not make clips of that length (it makes 5, 10 seconds). Choose another length.',
    });
    expect(videoRequestProblemOf(invalid({ reason: 'AUDIO_NOT_SUPPORTED' }))?.field).toBe('sound');
    expect(videoRequestProblemOf(invalid({ reason: 'ASPECT_RATIO_NOT_SUPPORTED' }))?.field).toBe('shape');
    expect(videoRequestProblemOf(invalid({ reason: 'COST_ABOVE_LIMIT', max_seconds: 10 }))?.message).toBe('This clip would cost more than the per-clip limit. Choose 10 seconds or less.');
    expect(videoRequestProblemOf(invalid({ reason: 'BRIEF_TOO_LONG', max_brief_chars: 3000 }))?.field).toBe('brief');
    expect(videoRequestProblemOf(invalid({ reason: 'MODEL_NOT_ENABLED' }))?.field).toBe('model');
  });

  it('leaves any other error to the usual handling', () => {
    expect(videoRequestProblemOf(new ApiError(409, { code: 'GENERATION_NOT_ELIGIBLE', message: 'Validate first.' }))).toBeNull();
    expect(videoRequestProblemOf(new Error('x'))).toBeNull();
  });
});
