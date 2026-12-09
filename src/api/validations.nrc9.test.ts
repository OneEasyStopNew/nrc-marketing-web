import { describe, expect, it, vi } from 'vitest';
import { creativesApi } from './creatives';
import { configureHttp } from './http';
import { validationsApi } from './validations';
import samples from './__fixtures__/validations.nrc9.json';

/** Video checks against Firoz's API branch feature/NRC-9-video-validation: his own samples, unchanged. */
const answer = (body: unknown) => configureHttp({
  fetch: vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }))),
  tokens: null, tenantId: null, baseUrl: 'https://api.test/v1/marketing',
});

const RUNS = [
  'video_validation_run_fail_spoken_claim', 'video_validation_run_needs_review_disclosure_short',
  'video_validation_run_needs_review_transcript_failed', 'video_validation_run_pass_silent', 'video_validation_run_failed',
] as const;

describe('video runs on NRC-9 (Firoz)', () => {
  it.each(RUNS)('reads %s', async (name) => {
    answer(samples[name].body);
    const r = await validationsApi.get(samples[name].body.validation_run_id);
    expect(r.input_kind).toBe('video');
  });
  it('reads a spoken claim with its time and the words said', async () => {
    answer(samples.video_validation_run_fail_spoken_claim.body);
    const r = await validationsApi.get('x');
    expect(r.findings[0].video).toMatchObject({ start_ms: 4200, end_ms: 6100, source: 'AUDIO' });
    expect(r.video_coverage?.sampling_note).toBeTruthy();
  });
  it('keeps a draft readable when its list of checks has a video check, and leaves that one out', async () => {
    const brief = { validation_run_id: 'b1', input_kind: 'brief', creative_version: 3, state: 'SUCCEEDED', outcome: 'PASS', is_current: true, evaluated_at: null };
    answer({
      headline: null, call_to_action: null, destination_url: null, site: null, audience: null, visual_instructions: null,
      id: 'cccccccc-0000-4000-8000-000000000001', study_id: 'ssssssss-0000-4000-8000-000000000001', version: 3, current_version: 3,
      original_prompt: 'Synthetic prompt', current_prompt: 'Synthetic prompt', caption: null, language: 'en', channel: 'facebook',
      post_format: 'feed_image', study_snapshot_id: 'snap-0001', study_snapshot_version: 2, asset_id: null, created_by: 'user-1',
      created_at: '2026-11-12T09:00:00Z', updated_at: '2026-11-12T09:30:00Z',
      validation_runs: [brief, { ...brief, validation_run_id: 'v1', input_kind: 'video', outcome: 'FAIL' }],
    });
    const { creative } = await creativesApi.get('cccccccc-0000-4000-8000-000000000001');
    expect(creative.validation_runs?.map((r) => r.validation_run_id)).toEqual(['b1']);
  });
});
