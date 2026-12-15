// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider, type UseQueryResult } from '@tanstack/react-query';
import fixture from '@/api/__fixtures__/videoModels.nrc10.json';
import type { Creative, GenerationEligibility } from '@/api/creatives';
import type { Job } from '@/api/jobs';
import { VideoModelList, type VideoRequestProblem } from '@/api/videoModels';
import { VideoGenerationStep } from './VideoGeneration';

/** Step 4 for a video, on Firoz's API PR #108 sample list (not merged). */

vi.mock('@/auth/AuthProvider', () => ({ useSession: () => ({ context: { tenant: { tenant_id: 'tenant-1' } } }) }));
const h = vi.hoisted((): { body: unknown; asset: unknown } => ({ body: null, asset: undefined }));
vi.mock('@/api/videoModels', async (orig) => {
  const real = await orig<typeof import('@/api/videoModels')>();
  return { ...real, videoModelsApi: { list: () => Promise.resolve(real.VideoModelList.parse(h.body ?? fixture.video_models.body)) } };
});
vi.mock('@/api/assets', () => ({
  useAsset: (id: string | null) => ({ data: id ? h.asset : undefined }),
  isPlaceholderImage: () => false, shortHash: (v: string) => v.slice(0, 8), assetDenied: () => false,
}));

afterEach(() => { cleanup(); vi.clearAllMocks(); h.body = null; h.asset = undefined; });

const creative = { id: 'cr-1', version: 2 } as Creative;
const eligibility = (eligible: boolean) => ({ data: { eligible, message: eligible ? '' : 'Validate the brief of this version first.' } }) as UseQueryResult<GenerationEligibility>;

function show({ eligible = true, job, problem = null, clipAssetId = null }: { eligible?: boolean; job?: Job; problem?: VideoRequestProblem | null; clipAssetId?: string | null } = {}) {
  const onGenerate = vi.fn();
  const onCheckClip = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <VideoGenerationStep creative={creative} editing={false} canGenerate eligibility={eligibility(eligible)} job={job} active={false} unsettled={false}
        starting={false} onGenerate={onGenerate} problem={problem} onChoiceChange={vi.fn()} canStop={false} stopping={false} onStop={vi.fn()}
        clipAssetId={clipAssetId} onCheckClip={clipAssetId ? onCheckClip : undefined} />
    </QueryClientProvider>,
  );
  return { onGenerate, onCheckClip };
}

/** A stored clip as GET /assets/{id} answers it (a Wan 2.7 clip made for the version). */
const CLIP = {
  asset_id: 'clip-1', mime_type: 'video/mp4', download_url: 'https://media.test/clip-1.mp4', width_px: 960, height_px: 960,
  origin: 'generated', provider: 'higgsfield', model: 'wan/v2.7/text-to-video', created_at: '2026-12-15T10:57:00Z',
  checksum_sha256: 'a'.repeat(64), video: { duration_ms: 2000, has_audio: false },
};

const generate = () => screen.findByRole('button', { name: 'Generate video' });

describe('Video step (NRC-10)', () => {
  it('shows the clip a draft already has when it is opened again, with its own check', async () => {
    h.asset = CLIP;
    const { onCheckClip } = show({ clipAssetId: 'clip-1' });
    // No job of this tab: the clip is still played, described and offered for its check.
    expect(await screen.findByRole('button', { name: 'Generate again' })).toBeTruthy();
    expect(screen.getAllByText('The video is made').length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Generated video for version 2').getAttribute('src')).toBe(CLIP.download_url);
    expect(screen.getAllByText('Silent').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Validate the video' }));
    expect(onCheckClip).toHaveBeenCalledTimes(1);
  });

  it('offers no clip check before a clip exists', async () => {
    show();
    await generate();
    expect(screen.queryByRole('button', { name: 'Validate the video' })).toBeNull();
    expect(screen.queryByText('The video is made')).toBeNull();
  });

  it('shows the default model with its lengths, shapes, sound, resolution and estimate', async () => {
    show();
    await generate();
    expect(screen.getByRole('combobox', { name: /Shape/ }).textContent).toContain('Tall 9:16');
    // 720p and 1080p models are listed, so the resolution can be chosen; it starts on the default model's.
    const resolution = screen.getByRole('combobox', { name: /Resolution/ });
    expect(resolution.textContent).toContain('720p');
    fireEvent.click(screen.getByRole('combobox', { name: /Shape/ }));
    expect(await screen.findByRole('option', { name: 'Square 1:1' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Wide 16:9' })).toBeTruthy();
    // Sound starts Off; the default model offers sound, so both are there.
    expect(screen.getByRole('radio', { name: 'Off' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: 'On' })).toBeTruthy();
    // Kling 3.0 Std, 3 seconds, silent: 3 × $0.0714.
    expect(screen.getByText('$0.21')).toBeTruthy();
  });

  it('sends the chosen shape and sound with the length and model', async () => {
    const { onGenerate } = show();
    const button = await generate();
    fireEvent.click(screen.getByRole('combobox', { name: /Shape/ }));
    fireEvent.click(await screen.findByRole('option', { name: 'Wide 16:9' }));
    fireEvent.click(screen.getByRole('radio', { name: 'On' }));
    fireEvent.click(button);
    expect(onGenerate).toHaveBeenCalledWith({ model: 'kling-video/v3.0/std/text-to-video', duration_seconds: 3, aspect_ratio: '16:9', audio: true });
  });

  it('choosing 1080p switches to the model that makes it', async () => {
    const { onGenerate } = show();
    const button = await generate();
    fireEvent.click(screen.getByRole('combobox', { name: /Resolution/ }));
    fireEvent.click(await screen.findByRole('option', { name: '1080p' }));
    expect(screen.getByRole('combobox', { name: /Video model/ }).textContent).toContain('Kling 2.6 Pro');
    fireEvent.click(button);
    // Kling 2.6 Pro makes 5 or 10 seconds, so the length moves to its first.
    expect(onGenerate).toHaveBeenCalledWith({ model: 'kling-video/v2.6/pro/text-to-video', duration_seconds: 5, aspect_ratio: '9:16', audio: false });
  });

  it('locks Shape and Resolution when the model offers only one of each', async () => {
    const only = fixture.video_models.body.items[1];
    h.body = { ...fixture.video_models.body, items: [{ ...only, aspect_ratios: ['9:16'] }] };
    show();
    await generate();
    const shape = screen.getByRole('combobox', { name: /Shape/ });
    const resolution = screen.getByRole('combobox', { name: /Resolution/ });
    const locked = (el: HTMLElement) => el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true';
    expect(shape.textContent).toContain('Tall 9:16');
    expect(resolution.textContent).toContain('720p');
    expect(locked(shape)).toBe(true);
    expect(locked(resolution)).toBe(true);
    // Wan 2.6 has no sound: Off, locked.
    expect(screen.getByRole('radio', { name: 'Off' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: 'On' }).getAttribute('aria-disabled')).toBe('true');
  });

  it('keeps Generate off until this version may be generated, and says why', async () => {
    show({ eligible: false });
    const button = await generate();
    expect(button.hasAttribute('disabled') || button.getAttribute('aria-disabled') === 'true').toBe(true);
    expect(screen.getByText('Validate the brief of this version first.')).toBeTruthy();
  });

  it('shows a refused input next to the inputs', async () => {
    show({ problem: { field: 'sound', message: 'This model cannot add sound. Turn sound off, or choose a model with sound.' } });
    await generate();
    expect(screen.getAllByText('This model cannot add sound. Turn sound off, or choose a model with sound.').length).toBeGreaterThan(0);
  });

  it('follows a running video job and shows what it was started with', async () => {
    const job = { job_id: 'j', kind: 'video_generation', state: 'WAITING_PROVIDER', duration_seconds: 7, audio: false, aspect_ratio: '9:16', result_asset_id: null } as Job;
    show({ job });
    await generate();
    // A toast on this branch, also read out by the live region: found at least once.
    expect(screen.getAllByText('The video is being generated').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Silent').length).toBeGreaterThan(0);
  });
});

// The sample stays readable by the schema this screen uses.
VideoModelList.parse(fixture.video_models.body);
