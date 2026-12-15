// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Creative } from '@/api/creatives';
import { useGeneration } from './useDraftChecks';

/**
 * The file of a version can be a generated clip (NRC-10): the API names it in asset_id like an
 * image. The page must read it as the version's video, never as its image.
 */

const h = vi.hoisted((): { mime: string | undefined; madeAt: string; job: unknown } => ({ mime: undefined, madeAt: '2026-12-15T10:59:00Z', job: null }));
vi.mock('@/auth/AuthProvider', () => ({ useSession: () => ({ context: { tenant: { tenant_id: 'tenant-1' } } }) }));
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/api/assets', () => ({
  useAsset: (id: string | null) => ({ data: id && h.mime ? { asset_id: id, mime_type: h.mime, created_at: h.madeAt } : undefined, isPending: false }),
  useDraftExport: () => ({ data: undefined, isPending: false }),
}));

// The job this tab started, as GET /jobs/{id} answers it.
vi.mock('@/api/jobs', async (orig) => {
  const real = await orig<typeof import('@/api/jobs')>();
  return { ...real, jobsApi: { ...real.jobsApi, get: () => Promise.resolve(h.job) } };
});

afterEach(() => { h.mime = undefined; h.madeAt = '2026-12-15T10:59:00Z'; h.job = null; sessionStorage.clear(); });

const JOB_ID = '3f2b8c1e-4a5d-4e6f-8a7b-9c0d1e2f3a4b';
/** A finished video job of this tab for version 1, whose clip is `clip-new`. */
const finishedClipJob = (completedAt: string) => {
  sessionStorage.setItem('nrc.job.tenant-1.cr-1', JSON.stringify({ job_id: JOB_ID, version: 1 }));
  h.job = { job_id: JOB_ID, kind: 'video_generation', creative_id: 'cr-1', creative_version: 1, state: 'SUCCEEDED', stage: 'stored', result_asset_id: 'clip-new', completed_at: completedAt };
};

// Test fixture: the hook reads only id, version and asset_id of a draft.
const CREATIVE = { id: 'cr-1', version: 1, asset_id: 'file-1' } as unknown as Creative;
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;
}
const read = () => renderHook(() => useGeneration(CREATIVE), { wrapper }).result.current;
const follow = () => renderHook(() => useGeneration(CREATIVE), { wrapper }).result;

describe('useGeneration: the file of the version', () => {
  it('reads a generated clip as the video of the version, not its image', () => {
    h.mime = 'video/mp4';
    const gen = read();
    expect(gen.videoAssetId).toBe('file-1');
    expect(gen.assetId).toBeNull();
  });

  it('reads a picture as the image of the version', () => {
    h.mime = 'image/png';
    const gen = read();
    expect(gen.assetId).toBe('file-1');
    expect(gen.videoAssetId).toBeNull();
  });

  it('follows the clip this tab has just made, not the clip the draft named before it', async () => {
    // The draft was read while its file was the earlier clip (file-1); the job ended after that.
    h.mime = 'video/mp4';
    finishedClipJob('2026-12-15T11:38:00Z');
    const gen = follow();
    await waitFor(() => expect(gen.current.videoAssetId).toBe('clip-new'));
    expect(gen.current.assetId).toBeNull();
  });

  it('keeps the file the draft names when it was made after this tab\'s job ended', async () => {
    // Another tab generated since: the stored job is the older one.
    h.mime = 'video/mp4';
    h.madeAt = '2026-12-15T12:00:00Z';
    finishedClipJob('2026-12-15T11:38:00Z');
    const gen = follow();
    await waitFor(() => expect(gen.current.job?.state).toBe('SUCCEEDED'));
    expect(gen.current.videoAssetId).toBe('file-1');
  });
});
