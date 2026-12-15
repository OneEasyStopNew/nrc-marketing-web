// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Creative } from '@/api/creatives';
import { useGeneration } from './useDraftChecks';

/**
 * The file of a version can be a generated clip (NRC-10): the API names it in asset_id like an
 * image. The page must read it as the version's video, never as its image.
 */

const h = vi.hoisted((): { mime: string | undefined } => ({ mime: undefined }));
vi.mock('@/auth/AuthProvider', () => ({ useSession: () => ({ context: { tenant: { tenant_id: 'tenant-1' } } }) }));
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/api/assets', () => ({
  useAsset: (id: string | null) => ({ data: id && h.mime ? { asset_id: id, mime_type: h.mime } : undefined, isPending: false }),
  useDraftExport: () => ({ data: undefined, isPending: false }),
}));

afterEach(() => { h.mime = undefined; sessionStorage.clear(); });

// Test fixture: the hook reads only id, version and asset_id of a draft.
const CREATIVE = { id: 'cr-1', version: 1, asset_id: 'file-1' } as unknown as Creative;
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;
}
const read = () => renderHook(() => useGeneration(CREATIVE), { wrapper }).result.current;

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
});
